const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { promisify } = require("node:util");

const scrypt = promisify(crypto.scrypt);
const root = __dirname;
const dataDirectory = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.join(root, ".private-data");
const productsFile = path.join(dataDirectory, "products.json");
const adminFile = path.join(dataDirectory, "admin.json");
const ordersFile = path.join(dataDirectory, "orders.json");
const usersFile = path.join(dataDirectory, "users.json");
const storeSettingsFile = path.join(dataDirectory, "store-settings.json");
const uploadDirectory = path.join(dataDirectory, "uploads");
const allowedCategories = new Set(["oversized", "graphic", "minimal", "streetwear"]);
const allowedSizes = new Set(["S", "M", "L", "XL"]);
const maxImageBytes = 5 * 1024 * 1024;
const maxProductRequestBytes = 7 * 1024 * 1024;
const sessionCookie = "aesthetic_admin_session";
const customerSessionCookie = "aesthetic_customer_session";
const sessionLifetime = 12 * 60 * 60 * 1000;
const sessions = new Map();
const customerSessions = new Map();
const loginAttempts = new Map();
const customerLoginAttempts = new Map();
const orderRateLimits = new Map();
const registrationRateLimits = new Map();
let productWrites = Promise.resolve();
let orderWrites = Promise.resolve();
let userWrites = Promise.resolve();
let storeSettingsWrites = Promise.resolve();

function sendJson(response, status, value, headers = {}) {
    response.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        ...headers
    });
    response.end(JSON.stringify(value));
}

function fail(status, message) {
    const error = new Error(message);
    error.status = status;
    return error;
}

async function readJsonBody(request, maxBytes = 16 * 1024) {
    const chunks = [];
    let size = 0;

    for await (const chunk of request) {
        size += chunk.length;
        if (size > maxBytes) {
            throw fail(413, "Request is too large.");
        }
        chunks.push(chunk);
    }

    try {
        return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
        throw fail(400, "Invalid JSON request.");
    }
}

function requireSameOrigin(request) {
    const origin = request.headers.origin;

    let originHost;
    try {
        originHost = new URL(origin).host;
    } catch {
        throw fail(403, "Request origin was not accepted.");
    }

    if (originHost !== request.headers.host) {
        throw fail(403, "Request origin was not accepted.");
    }
}

function getSession(request) {
    const cookieHeader = request.headers.cookie || "";
    const cookie = cookieHeader.split(";").map(value => value.trim())
        .find(value => value.startsWith(`${sessionCookie}=`));

    if (!cookie) return null;

    const token = cookie.slice(sessionCookie.length + 1);
    const session = sessions.get(token);
    if (!session) return null;

    if (session.expiresAt <= Date.now()) {
        sessions.delete(token);
        return null;
    }

    session.expiresAt = Date.now() + sessionLifetime;
    return { token, session };
}

function sessionCookieHeader(token) {
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    return `${sessionCookie}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionLifetime / 1000}${secure}`;
}

function getCustomerSession(request) {
    const cookieHeader = request.headers.cookie || "";
    const cookie = cookieHeader.split(";").map(value => value.trim())
        .find(value => value.startsWith(`${customerSessionCookie}=`));

    if (!cookie) return null;

    const token = cookie.slice(customerSessionCookie.length + 1);
    const session = customerSessions.get(token);
    if (!session) return null;

    if (session.expiresAt <= Date.now()) {
        customerSessions.delete(token);
        return null;
    }

    session.expiresAt = Date.now() + sessionLifetime;
    return { token, userId: session.userId };
}

function customerSessionCookieHeader(token) {
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    return `${customerSessionCookie}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionLifetime / 1000}${secure}`;
}

function clearCustomerSessionCookie() {
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    return `${customerSessionCookie}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`;
}

async function readProducts() {
    const content = await fs.readFile(productsFile, "utf8");
    const products = JSON.parse(content);
    if (!Array.isArray(products)) {
        throw new Error("Product storage must contain a JSON array.");
    }
    return products;
}

async function readOrders() {
    const content = await fs.readFile(ordersFile, "utf8");
    const orders = JSON.parse(content);
    if (!Array.isArray(orders)) {
        throw new Error("Order storage must contain a JSON array.");
    }
    return orders;
}

async function readUsers() {
    const content = await fs.readFile(usersFile, "utf8");
    const users = JSON.parse(content);
    if (!Array.isArray(users)) {
        throw new Error("User storage must contain a JSON array.");
    }
    return users;
}

async function readStoreSettings() {
    const content = await fs.readFile(storeSettingsFile, "utf8");
    const settings = JSON.parse(content);
    if (!settings || typeof settings !== "object" || Array.isArray(settings) ||
        typeof settings.whatsappNumber !== "string") {
        throw new Error("Store settings are invalid.");
    }
    return { whatsappNumber: settings.whatsappNumber };
}

async function initializeProductStore() {
    try {
        await readProducts();
        return;
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }

    const seedProducts = await fs.readFile(path.join(root, "data", "products.json"), "utf8");
    try {
        await fs.writeFile(productsFile, seedProducts, { encoding: "utf8", flag: "wx" });
    } catch (error) {
        if (error.code !== "EEXIST") throw error;
    }
    await readProducts();
}

async function initializeUserStore() {
    try {
        await readUsers();
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        await fs.writeFile(usersFile, "[]\n", { encoding: "utf8", flag: "wx", mode: 0o600 });
    }
}

async function initializeOrderStore() {
    try {
        await readOrders();
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        await fs.writeFile(ordersFile, "[]\n", { encoding: "utf8", flag: "wx" });
    }
}

async function initializeStoreSettings() {
    try {
        await readStoreSettings();
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        await fs.writeFile(storeSettingsFile, "{\"whatsappNumber\":\"\"}\n", {
            encoding: "utf8",
            flag: "wx",
            mode: 0o600
        });
    }
}

function normalizeWhatsAppNumber(value) {
    if (typeof value !== "string") {
        throw fail(400, "Enter the admin WhatsApp number with country code.");
    }

    const number = value.trim();
    if (!number) return "";
    if (!/^\+?[0-9\s()-]+$/.test(number)) {
        throw fail(400, "Use only digits, spaces, +, parentheses or hyphens.");
    }

    const digits = number.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 15) {
        throw fail(400, "WhatsApp number must have 8 to 15 digits, including country code.");
    }
    return digits;
}

async function updateStoreSettings(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw fail(400, "Store settings are required.");
    }

    const settings = { whatsappNumber: normalizeWhatsAppNumber(input.whatsappNumber) };
    const write = storeSettingsWrites.then(async () => {
        const temporaryFile = `${storeSettingsFile}.${crypto.randomBytes(6).toString("hex")}.tmp`;
        try {
            await fs.writeFile(temporaryFile, `${JSON.stringify(settings, null, 2)}\n`, {
                encoding: "utf8",
                mode: 0o600
            });
            await fs.rename(temporaryFile, storeSettingsFile);
        } catch (error) {
            await fs.rm(temporaryFile, { force: true });
            throw error;
        }
        return settings;
    });

    storeSettingsWrites = write.catch(() => {});
    return write;
}

function validateProduct(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw fail(400, "Product details are required.");
    }

    const name = typeof input.name === "string" ? input.name.trim() : "";
    const badge = typeof input.badge === "string" ? input.badge.trim() : "";
    const category = input.category;
    const image = typeof input.image === "string" ? input.image : "";
    const price = Number(input.price);

    if (!name || name.length > 80) throw fail(400, "Enter a product name up to 80 characters.");
    if (!Number.isSafeInteger(price) || price < 1 || price > 1000000) {
        throw fail(400, "Enter a valid product price.");
    }
    if (!allowedCategories.has(category)) throw fail(400, "Choose a valid product category.");
    if (badge.length > 20) throw fail(400, "Badge must be 20 characters or fewer.");
    const imageMatch = /^data:(image\/jpeg|image\/png|image\/webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image);
    if (!imageMatch) throw fail(400, "Upload a JPG, PNG or WebP product photo.");

    const imageBuffer = Buffer.from(imageMatch[2], "base64");
    if (imageBuffer.length === 0 || imageBuffer.length > maxImageBytes ||
        imageBuffer.toString("base64") !== imageMatch[2]) {
        throw fail(400, "Product photo must be valid and 5 MB or smaller.");
    }

    const imageType = imageMatch[1];
    const signatureIsValid = imageType === "image/jpeg"
        ? imageBuffer.length >= 3 && imageBuffer[0] === 0xff && imageBuffer[1] === 0xd8 && imageBuffer[2] === 0xff
        : imageType === "image/png"
            ? imageBuffer.length >= 8 && imageBuffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
            : imageBuffer.length >= 12 && imageBuffer.toString("ascii", 0, 4) === "RIFF" &&
                imageBuffer.toString("ascii", 8, 12) === "WEBP";

    if (!signatureIsValid) throw fail(400, "The selected file is not a valid image.");

    const imageExtension = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp"
    }[imageType];

    return { name, price, category, badge, imageBuffer, imageExtension };
}

async function addProduct(input) {
    const productData = validateProduct(input);
    const imageFilename = `${crypto.randomUUID()}.${productData.imageExtension}`;
    const imagePath = path.join(uploadDirectory, imageFilename);
    const write = productWrites.then(async () => {
        const products = await readProducts();
        const id = products.reduce((largest, product) => Math.max(largest, product.id), 0) + 1;
        const { imageBuffer } = productData;
        const details = {
            name: productData.name,
            price: productData.price,
            category: productData.category,
            badge: productData.badge
        };
        const product = { id, ...details, image: `/uploads/${imageFilename}` };
        const temporaryFile = `${productsFile}.${crypto.randomBytes(6).toString("hex")}.tmp`;
        let imageCreated = false;

        try {
            await fs.mkdir(uploadDirectory, { recursive: true });
            await fs.writeFile(imagePath, imageBuffer, { flag: "wx" });
            imageCreated = true;
            await fs.writeFile(temporaryFile, `${JSON.stringify([product, ...products], null, 2)}\n`, "utf8");
            await fs.rename(temporaryFile, productsFile);
        } catch (error) {
            await fs.rm(temporaryFile, { force: true });
            if (imageCreated) await fs.rm(imagePath, { force: true });
            throw error;
        }

        return product;
    });

    productWrites = write.catch(() => {});
    return write;
}

function enforceRegistrationRateLimit(request) {
    const address = request.socket.remoteAddress || "unknown";
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const attempt = registrationRateLimits.get(address);
    const current = !attempt || now - attempt.startedAt >= windowMs
        ? { startedAt: now, count: 0 }
        : attempt;

    if (current.count >= 5) throw fail(429, "Too many registration attempts. Please try again later.");
    current.count += 1;
    registrationRateLimits.set(address, current);
}

function normalizeAccountPhone(value) {
    if (typeof value !== "string") {
        throw fail(400, "Enter a valid phone number with country code.");
    }

    const phone = value.trim();
    if (!/^\+?[0-9\s()-]+$/.test(phone)) {
        throw fail(400, "Use only digits, spaces, +, parentheses or hyphens in the phone number.");
    }

    const digits = phone.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 15) {
        throw fail(400, "Phone number must have 8 to 15 digits.");
    }
    return digits;
}

function checkCustomerLoginRateLimit(request) {
    const address = request.socket.remoteAddress || "unknown";
    const attempt = customerLoginAttempts.get(address);
    if (attempt && attempt.blockedUntil > Date.now()) {
        throw fail(429, "Too many sign-in attempts. Try again in 15 minutes.");
    }
    if (attempt && attempt.blockedUntil) customerLoginAttempts.delete(address);
    return address;
}

function recordCustomerLoginFailure(address) {
    const attempt = customerLoginAttempts.get(address) || { count: 0, blockedUntil: 0 };
    attempt.count += 1;
    if (attempt.count >= 5) {
        attempt.count = 0;
        attempt.blockedUntil = Date.now() + 15 * 60 * 1000;
    }
    customerLoginAttempts.set(address, attempt);
}

async function loginCustomer(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw fail(400, "Enter your phone number and password.");
    }

    const identifier = typeof input.phone === "string" ? input.phone.trim() : "";
    const password = typeof input.password === "string" ? input.password : "";
    if (!identifier || !password || password.length > 128) {
        throw fail(400, "Enter your phone number and password.");
    }

    const isEmail = identifier.includes("@");
    const email = isEmail ? identifier.toLowerCase() : "";
    if (isEmail && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
        throw fail(400, "Enter a valid phone number or registered email.");
    }
    const phone = isEmail ? "" : normalizeAccountPhone(identifier);

    const users = await readUsers();
    const user = users.find(candidate =>
        (phone && candidate.phone === phone) || (email && candidate.email === email)
    );
    if (user && (!/^[a-f0-9]{32}$/i.test(user.salt) ||
        !/^[a-f0-9]{128}$/i.test(user.hash))) {
        throw new Error("Stored customer password data is invalid.");
    }
    const salt = user ? Buffer.from(user.salt, "hex") : Buffer.alloc(16);
    const submittedHash = await scrypt(password, salt, 64);
    const passwordMatches = Boolean(user) &&
        crypto.timingSafeEqual(submittedHash, Buffer.from(user.hash, "hex"));
    if (!user || !passwordMatches) {
        throw fail(401, "Invalid phone number or password.");
    }

    for (const [existingToken, session] of customerSessions) {
        if (session.expiresAt <= Date.now()) customerSessions.delete(existingToken);
    }
    const token = crypto.randomBytes(32).toString("base64url");
    customerSessions.set(token, { userId: user.id, expiresAt: Date.now() + sessionLifetime });
    return {
        token,
        user: { name: user.name, email: user.email, phone: user.phone || "" }
    };
}

async function updateCustomerPhone(userId, input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw fail(400, "Enter a valid phone number.");
    }
    const phone = normalizeAccountPhone(input.phone);
    const write = userWrites.then(async () => {
        const users = await readUsers();
        const user = users.find(candidate => candidate.id === userId);
        if (!user) throw fail(404, "Account was not found.");
        if (users.some(candidate => candidate.id !== userId && candidate.phone === phone)) {
            throw fail(409, "An account with this phone number already exists.");
        }

        const updatedUsers = users.map(candidate =>
            candidate.id === userId ? { ...candidate, phone } : candidate
        );
        const temporaryFile = `${usersFile}.${crypto.randomBytes(6).toString("hex")}.tmp`;
        try {
            await fs.writeFile(temporaryFile, `${JSON.stringify(updatedUsers, null, 2)}\n`, {
                encoding: "utf8",
                mode: 0o600
            });
            await fs.rename(temporaryFile, usersFile);
        } catch (error) {
            await fs.rm(temporaryFile, { force: true });
            throw error;
        }
        return { phone };
    });

    userWrites = write.catch(() => {});
    return write;
}

async function registerUser(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw fail(400, "Registration details are required.");
    }

    const name = typeof input.name === "string" ? input.name.trim() : "";
    const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    const phone = normalizeAccountPhone(input.phone);
    const password = typeof input.password === "string" ? input.password : "";

    if (!name || name.length > 100) throw fail(400, "Enter your name (up to 100 characters).");
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw fail(400, "Enter a valid email address.");
    }
    if (password.length < 10 || password.length > 128) {
        throw fail(400, "Password must be between 10 and 128 characters.");
    }
    if (input.terms !== true) throw fail(400, "Please accept the terms to create an account.");

    const salt = crypto.randomBytes(16);
    const hash = await scrypt(password, salt, 64);
    const write = userWrites.then(async () => {
        const users = await readUsers();
        if (users.some(user => user.email === email || user.phone === phone)) {
            throw fail(409, "An account with this email or phone number already exists.");
        }

        const user = {
            id: crypto.randomUUID(),
            name,
            email,
            phone,
            salt: salt.toString("hex"),
            hash: hash.toString("hex"),
            createdAt: new Date().toISOString()
        };
        const temporaryFile = `${usersFile}.${crypto.randomBytes(6).toString("hex")}.tmp`;

        try {
            await fs.writeFile(temporaryFile, `${JSON.stringify([user, ...users], null, 2)}\n`, {
                encoding: "utf8",
                mode: 0o600
            });
            await fs.rename(temporaryFile, usersFile);
        } catch (error) {
            await fs.rm(temporaryFile, { force: true });
            throw error;
        }
    });

    userWrites = write.catch(() => {});
    await write;
}

function validateOrder(input) {
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        !input.customer || typeof input.customer !== "object" || Array.isArray(input.customer)) {
        throw fail(400, "Customer and order details are required.");
    }
    if (input.consent !== true) throw fail(400, "Please agree to share your details to process the order.");

    const source = input.customer;
    const customer = {
        name: typeof source.name === "string" ? source.name.trim() : "",
        phone: typeof source.phone === "string" ? source.phone.trim() : "",
        email: typeof source.email === "string" ? source.email.trim().toLowerCase() : "",
        address: typeof source.address === "string" ? source.address.trim() : "",
        city: typeof source.city === "string" ? source.city.trim() : "",
        state: typeof source.state === "string" ? source.state.trim() : "",
        pincode: typeof source.pincode === "string" ? source.pincode.trim() : ""
    };
    const normalizedPhone = customer.phone.replace(/[\s()+-]/g, "");

    if (!customer.name || customer.name.length > 100) throw fail(400, "Enter a valid full name.");
    if (!/^\d{10,13}$/.test(normalizedPhone)) throw fail(400, "Enter a valid mobile number.");
    if (customer.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) {
        throw fail(400, "Enter a valid email address.");
    }
    if (customer.address.length < 5 || customer.address.length > 300) {
        throw fail(400, "Enter a delivery address up to 300 characters.");
    }
    if (!customer.city || customer.city.length > 80) throw fail(400, "Enter a valid city.");
    if (!customer.state || customer.state.length > 80) throw fail(400, "Enter a valid state.");
    if (!/^[1-9]\d{5}$/.test(customer.pincode)) throw fail(400, "Enter a valid 6-digit PIN code.");
    if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 50) {
        throw fail(400, "Your order must contain between 1 and 50 items.");
    }

    const requestedItems = input.items.map(item => {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
            throw fail(400, "Invalid item in order.");
        }

        const id = Number(item.id);
        const quantity = Number(item.quantity);
        const size = item.size;
        if (!Number.isSafeInteger(id) || id < 1 ||
            !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99 ||
            !allowedSizes.has(size)) {
            throw fail(400, "Invalid product, size or quantity in order.");
        }
        return { id, size, quantity };
    });

    return { customer, requestedItems };
}

async function createOrder(input) {
    const { customer, requestedItems } = validateOrder(input);
    const write = orderWrites.then(async () => {
        const products = await readProducts();
        const items = requestedItems.map(requested => {
            const product = products.find(candidate => candidate.id === requested.id);
            if (!product) throw fail(400, "A product in your cart is no longer available.");
            return {
                productId: product.id,
                name: product.name,
                price: product.price,
                image: product.image,
                size: requested.size,
                quantity: requested.quantity,
                lineTotal: product.price * requested.quantity
            };
        });
        const total = items.reduce((sum, item) => sum + item.lineTotal, 0);
        const order = {
            id: crypto.randomUUID(),
            orderNumber: `AE-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
            createdAt: new Date().toISOString(),
            customer,
            items,
            total,
            status: "Pending"
        };
        const orders = await readOrders();
        const temporaryFile = `${ordersFile}.${crypto.randomBytes(6).toString("hex")}.tmp`;

        try {
            await fs.writeFile(temporaryFile, `${JSON.stringify([order, ...orders], null, 2)}\n`, "utf8");
            await fs.rename(temporaryFile, ordersFile);
        } catch (error) {
            await fs.rm(temporaryFile, { force: true });
            throw error;
        }

        return { orderNumber: order.orderNumber, total: order.total, createdAt: order.createdAt };
    });

    orderWrites = write.catch(() => {});
    return write;
}

function enforceOrderRateLimit(request) {
    const address = request.socket.remoteAddress || "unknown";
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const attempt = orderRateLimits.get(address);
    const current = !attempt || now - attempt.startedAt >= windowMs
        ? { startedAt: now, count: 0 }
        : attempt;

    if (current.count >= 20) throw fail(429, "Too many order attempts. Please try again later.");
    current.count += 1;
    orderRateLimits.set(address, current);
}

async function serveUploadedImage(response, pathname) {
    const filename = pathname.slice("/uploads/".length);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/i.test(filename)) {
        throw fail(404, "Not found.");
    }

    let image;
    try {
        image = await fs.readFile(path.join(uploadDirectory, filename));
    } catch (error) {
        if (error.code === "ENOENT") throw fail(404, "Not found.");
        throw error;
    }

    const contentType = {
        ".jpg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp"
    }[path.extname(filename)];
    response.writeHead(200, {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff"
    });
    response.end(image);
}

async function serveStatic(request, response, pathname) {
    let decodedPath;
    try {
        decodedPath = decodeURIComponent(pathname);
    } catch {
        throw fail(400, "Invalid URL path.");
    }

    if (decodedPath === "/") decodedPath = "/INDEX.html";
    const filePath = path.resolve(root, `.${decodedPath}`);
    const relativePath = path.relative(root, filePath);
    const pathSegments = relativePath.split(path.sep);
    const protectedDirectories = [dataDirectory, path.join(root, "data")];
    const protectedFiles = new Set([".gitignore", "package.json", "server.js", "setup-admin.ps1"]);
    const isProtectedDirectory = protectedDirectories.some(directory =>
        filePath === directory || filePath.startsWith(`${directory}${path.sep}`)
    );

    if (relativePath.startsWith("..") || path.isAbsolute(relativePath) ||
        isProtectedDirectory || pathSegments.some(segment => segment.startsWith(".")) ||
        protectedFiles.has(relativePath)) {
        throw fail(404, "Not found.");
    }

    const contentTypes = {
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".ico": "image/x-icon",
        ".jpeg": "image/jpeg",
        ".jpg": "image/jpeg",
        ".js": "text/javascript; charset=utf-8",
        ".png": "image/png",
        ".svg": "image/svg+xml",
        ".webp": "image/webp"
    };

    let file;
    try {
        const info = await fs.stat(filePath);
        if (!info.isFile()) throw fail(404, "Not found.");
        file = await fs.readFile(filePath);
    } catch (error) {
        if (error.status) throw error;
        if (error.code === "ENOENT" || error.code === "EISDIR") throw fail(404, "Not found.");
        throw error;
    }

    response.writeHead(200, {
        "Content-Type": contentTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
    });
    response.end(file);
}

async function handleApi(request, response, pathname) {
    if (request.method === "GET" && pathname === "/api/products") {
        sendJson(response, 200, await readProducts());
        return;
    }

    if (request.method === "GET" && pathname === "/api/customer/session") {
        const session = getCustomerSession(request);
        if (!session) {
            sendJson(response, 200, { authenticated: false });
            return;
        }

        const users = await readUsers();
        const user = users.find(candidate => candidate.id === session.userId);
        if (!user) {
            customerSessions.delete(session.token);
            sendJson(response, 200, { authenticated: false });
            return;
        }
        sendJson(response, 200, {
            authenticated: true,
            user: { name: user.name, email: user.email, phone: user.phone || "" }
        });
        return;
    }

    if (request.method === "POST" && pathname === "/api/customer/login") {
        requireSameOrigin(request);
        const address = checkCustomerLoginRateLimit(request);
        try {
            const result = await loginCustomer(await readJsonBody(request));
            customerLoginAttempts.delete(address);
            sendJson(response, 200, { authenticated: true, user: result.user }, {
                "Set-Cookie": customerSessionCookieHeader(result.token)
            });
        } catch (error) {
            if (error.status === 401) recordCustomerLoginFailure(address);
            throw error;
        }
        return;
    }

    if (request.method === "POST" && pathname === "/api/customer/logout") {
        requireSameOrigin(request);
        const session = getCustomerSession(request);
        if (session) customerSessions.delete(session.token);
        sendJson(response, 200, { authenticated: false }, {
            "Set-Cookie": clearCustomerSessionCookie()
        });
        return;
    }

    if (request.method === "POST" && pathname === "/api/customer/phone") {
        requireSameOrigin(request);
        const session = getCustomerSession(request);
        if (!session) throw fail(401, "Please sign in first.");
        sendJson(response, 200, await updateCustomerPhone(
            session.userId,
            await readJsonBody(request)
        ));
        return;
    }

    if (request.method === "GET" && pathname === "/api/store-settings") {
        sendJson(response, 200, await readStoreSettings());
        return;
    }

    if (request.method === "GET" && pathname === "/api/session") {
        sendJson(response, 200, { authenticated: Boolean(getSession(request)) });
        return;
    }

    if (request.method === "POST" && pathname === "/api/store-settings") {
        requireSameOrigin(request);
        if (!getSession(request)) throw fail(401, "Please log in as admin first.");
        sendJson(response, 200, await updateStoreSettings(await readJsonBody(request)));
        return;
    }

    if (request.method === "GET" && pathname === "/api/orders") {
        if (!getSession(request)) throw fail(401, "Please log in as admin first.");
        sendJson(response, 200, await readOrders());
        return;
    }

    if (request.method === "POST" && pathname === "/api/orders") {
        requireSameOrigin(request);
        enforceOrderRateLimit(request);
        const result = await createOrder(await readJsonBody(request));
        sendJson(response, 201, result);
        return;
    }

    if (request.method === "POST" && pathname === "/api/register") {
        requireSameOrigin(request);
        enforceRegistrationRateLimit(request);
        await registerUser(await readJsonBody(request));
        sendJson(response, 201, { registered: true });
        return;
    }

    if (request.method === "POST" && pathname === "/api/login") {
        requireSameOrigin(request);
        const address = request.socket.remoteAddress || "unknown";
        const attempts = loginAttempts.get(address) || { count: 0, blockedUntil: 0 };

        if (attempts.blockedUntil > Date.now()) {
            throw fail(429, "Too many login attempts. Try again in 15 minutes.");
        }
        if (attempts.blockedUntil) {
            attempts.blockedUntil = 0;
            attempts.count = 0;
        }

        const body = await readJsonBody(request);
        const username = typeof body.username === "string" ? body.username : "";
        const password = typeof body.password === "string" ? body.password : "";
        if (username.length > 64 || password.length > 256) {
            throw fail(400, "Invalid username or password.");
        }
        const passwordHash = await scrypt(password, adminConfig.salt, 64);
        const usernameMatches = username === adminConfig.username;
        const passwordMatches = crypto.timingSafeEqual(passwordHash, Buffer.from(adminConfig.hash, "hex"));

        if (!usernameMatches || !passwordMatches) {
            attempts.count += 1;
            if (attempts.count >= 5) {
                attempts.count = 0;
                attempts.blockedUntil = Date.now() + 15 * 60 * 1000;
            }
            loginAttempts.set(address, attempts);
            throw fail(attempts.blockedUntil ? 429 : 401,
                attempts.blockedUntil ? "Too many login attempts. Try again in 15 minutes." : "Invalid username or password.");
        }

        loginAttempts.delete(address);
        for (const [existingToken, session] of sessions) {
            if (session.expiresAt <= Date.now()) sessions.delete(existingToken);
        }
        const token = crypto.randomBytes(32).toString("base64url");
        sessions.set(token, { expiresAt: Date.now() + sessionLifetime });
        sendJson(response, 200, { authenticated: true }, {
            "Set-Cookie": sessionCookieHeader(token)
        });
        return;
    }

    if (request.method === "POST" && pathname === "/api/logout") {
        requireSameOrigin(request);
        const session = getSession(request);
        if (session) sessions.delete(session.token);
        sendJson(response, 200, { authenticated: false }, {
            "Set-Cookie": `${sessionCookie}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${process.env.NODE_ENV === "production" ? "; Secure" : ""}`
        });
        return;
    }

    if (request.method === "POST" && pathname === "/api/products") {
        requireSameOrigin(request);
        if (!getSession(request)) throw fail(401, "Please log in as admin first.");
        const product = await addProduct(await readJsonBody(request, maxProductRequestBytes));
        sendJson(response, 201, product);
        return;
    }

    throw fail(404, "API route not found.");
}

async function setupAdmin() {
    const username = process.env.ADMIN_USERNAME;
    const password = process.env.ADMIN_PASSWORD;

    if (!username || username.trim().length < 3 || username.length > 64) {
        throw new Error("Admin username must be between 3 and 64 characters.");
    }
    if (!password || password.length < 12 || password.length > 256) {
        throw new Error("Admin password must be between 12 and 256 characters.");
    }

    await fs.mkdir(dataDirectory, { recursive: true });
    const salt = crypto.randomBytes(16);
    const hash = await scrypt(password, salt, 64);

    try {
        await fs.writeFile(adminFile, `${JSON.stringify({
            username: username.trim(),
            salt: salt.toString("hex"),
            hash: hash.toString("hex")
        }, null, 2)}\n`, { encoding: "utf8", flag: "wx", mode: 0o600 });
    } catch (error) {
        if (error.code === "EEXIST") {
            throw new Error("Admin is already set up. Remove the private admin file to reset credentials.");
        }
        throw error;
    }

    console.log("Admin login created. Start the website with: npm start");
}

async function startServer() {
    await fs.mkdir(dataDirectory, { recursive: true });
    await initializeProductStore();
    await initializeUserStore();
    await initializeOrderStore();
    await initializeStoreSettings();

    try {
        adminConfig = JSON.parse(await fs.readFile(adminFile, "utf8"));
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD) {
            throw new Error("Admin is not configured. Set ADMIN_USERNAME and ADMIN_PASSWORD, or run setup-admin.ps1 first.");
        }
        await setupAdmin();
        adminConfig = JSON.parse(await fs.readFile(adminFile, "utf8"));
    }
    if (!adminConfig.username || !/^[a-f0-9]{32}$/i.test(adminConfig.salt) ||
        !/^[a-f0-9]{128}$/i.test(adminConfig.hash)) {
        throw new Error("Admin credential file is invalid.");
    }

    const server = http.createServer(async (request, response) => {
        try {
            const url = new URL(request.url, "http://localhost");
            if (url.pathname.startsWith("/api/")) {
                await handleApi(request, response, url.pathname);
                return;
            }
            if (url.pathname.startsWith("/uploads/")) {
                if (request.method !== "GET" && request.method !== "HEAD") {
                    throw fail(405, "Method not allowed.");
                }
                await serveUploadedImage(response, url.pathname);
                return;
            }
            if (request.method !== "GET" && request.method !== "HEAD") {
                throw fail(405, "Method not allowed.");
            }
            await serveStatic(request, response, url.pathname);
        } catch (error) {
            if (!response.headersSent) {
                sendJson(response, error.status || 500, {
                    error: error.status ? error.message : "Server error."
                });
            } else {
                response.destroy();
            }
            if (!error.status) console.error(error);
        }
    });

    const port = Number(process.env.PORT) || 3003;
    const host = process.env.HOST || "127.0.0.1";
    server.listen(port, host, () => {
        console.log(`AESTHETIC store running at http://${host}:${port}`);
    });
}

let adminConfig;

if (process.argv[2] === "--setup-admin") {
    setupAdmin().catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
} else {
    startServer().catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
