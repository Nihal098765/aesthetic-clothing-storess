async function apiRequest(url, options = {}) {
    let response;
    try {
        response = await fetch(url, {
            credentials: "same-origin",
            ...options
        });
    } catch {
        throw new Error("Admin server is unreachable. Start it with npm start, then open its address.");
    }

    const contentType = response.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("application/json")) {
        throw new Error("Admin API was not found. Start the Node server with npm start, not Live Server.");
    }

    let result;
    try {
        result = await response.json();
    } catch {
        throw new Error("Admin API returned invalid JSON. Restart the Node server with npm start.");
    }

    if (!response.ok) {
        throw new Error(result.error || "The request could not be completed.");
    }

    return result;
}

const adminLoginForm = document.getElementById("adminLoginForm");
const adminProductPanel = document.getElementById("adminProductPanel");
const adminSettingsPanel = document.getElementById("adminSettingsPanel");
const adminOrdersPanel = document.getElementById("adminOrdersPanel");
const adminLoginMessage = document.getElementById("adminLoginMessage");
const adminProductMessage = document.getElementById("adminProductMessage");
const adminSettingsForm = document.getElementById("adminSettingsForm");
const adminSettingsMessage = document.getElementById("adminSettingsMessage");
const adminOrderMessage = document.getElementById("adminOrderMessage");
const adminViewStore = document.getElementById("adminViewStore");
const adminOrderList = document.getElementById("adminOrderList");
const productImageInput = document.getElementById("productImage");
const productImagePreview = document.getElementById("productImagePreview");
const maxImageBytes = 5 * 1024 * 1024;
let productImagePreviewUrl = null;

function clearProductImagePreview() {
    if (productImagePreviewUrl) {
        URL.revokeObjectURL(productImagePreviewUrl);
        productImagePreviewUrl = null;
    }

    productImagePreview.removeAttribute("src");
    productImagePreview.hidden = true;
}

productImageInput.addEventListener("change", () => {
    clearProductImagePreview();
    const file = productImageInput.files[0];
    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        productImageInput.value = "";
        adminProductMessage.textContent = "Choose a JPG, PNG or WebP photo.";
        return;
    }

    if (file.size > maxImageBytes) {
        productImageInput.value = "";
        adminProductMessage.textContent = "Photo must be 5 MB or smaller.";
        return;
    }

    adminProductMessage.textContent = "";
    productImagePreviewUrl = URL.createObjectURL(file);
    productImagePreview.src = productImagePreviewUrl;
    productImagePreview.hidden = false;
});

function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener("load", () => {
            if (typeof reader.result === "string") {
                resolve(reader.result);
            } else {
                reject(new Error("Could not read the selected photo."));
            }
        }, { once: true });
        reader.addEventListener("error", () => {
            reject(new Error("Could not read the selected photo."));
        }, { once: true });
        reader.readAsDataURL(file);
    });
}

function setAuthenticated(authenticated) {
    adminLoginForm.hidden = authenticated;
    adminProductPanel.hidden = !authenticated;
    adminSettingsPanel.hidden = !authenticated;
    adminOrdersPanel.hidden = !authenticated;

    if (authenticated) {
        document.getElementById("productName").focus();
        loadStoreSettings().catch(error => {
            adminSettingsMessage.textContent = error.message;
        });
        loadOrders().catch(error => {
            adminOrderMessage.textContent = error.message;
        });
    } else {
        adminSettingsForm.reset();
        adminSettingsMessage.textContent = "";
        adminOrderList.replaceChildren();
        adminOrderMessage.textContent = "";
    }
}

async function loadStoreSettings() {
    adminSettingsMessage.textContent = "";
    const settings = await apiRequest("/api/store-settings");
    if (!settings || typeof settings.whatsappNumber !== "string") {
        throw new Error("The server returned invalid store settings.");
    }
    document.getElementById("adminWhatsAppNumber").value =
        settings.whatsappNumber ? `+${settings.whatsappNumber}` : "";
}

function addOrderText(parent, tagName, text, className) {
    const element = document.createElement(tagName);
    element.textContent = text;
    if (className) element.className = className;
    parent.appendChild(element);
    return element;
}

function renderOrders(orders) {
    adminOrderList.replaceChildren();
    if (orders.length === 0) {
        addOrderText(adminOrderList, "p", "No customer orders yet.", "admin-no-orders");
        return;
    }

    orders.forEach(order => {
        const card = document.createElement("article");
        card.className = "admin-order-card";
        addOrderText(card, "h3", `${order.orderNumber} · ${order.status}`);
        addOrderText(card, "p", new Date(order.createdAt).toLocaleString("en-IN"), "admin-order-date");
        addOrderText(card, "p", `Name: ${order.customer.name}`);
        addOrderText(card, "p", `Mobile: ${order.customer.phone}`);
        addOrderText(card, "p", `Email: ${order.customer.email}`);
        addOrderText(card, "p", `Address: ${order.customer.address}, ${order.customer.city}, ${order.customer.state} ${order.customer.pincode}`);

        const itemList = document.createElement("ul");
        order.items.forEach(item => {
            addOrderText(
                itemList,
                "li",
                `${item.name} · ${item.size} × ${item.quantity} — ₹${item.lineTotal.toLocaleString("en-IN")}`
            );
        });
        card.appendChild(itemList);
        addOrderText(card, "p", `Total: ₹${order.total.toLocaleString("en-IN")}`, "admin-order-total");
        adminOrderList.appendChild(card);
    });
}

async function loadOrders() {
    adminOrderMessage.textContent = "";
    const orders = await apiRequest("/api/orders");
    if (!Array.isArray(orders)) {
        throw new Error("The server returned invalid order data.");
    }
    renderOrders(orders);
}

document.getElementById("refreshOrders").addEventListener("click", () => {
    loadOrders().catch(error => {
        adminOrderMessage.textContent = error.message;
    });
});

adminSettingsForm.addEventListener("submit", async event => {
    event.preventDefault();
    adminSettingsMessage.textContent = "";
    const submitButton = adminSettingsForm.querySelector("button[type='submit']");
    submitButton.disabled = true;

    try {
        const formData = new FormData(adminSettingsForm);
        const settings = await apiRequest("/api/store-settings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                whatsappNumber: formData.get("whatsappNumber")
            })
        });
        document.getElementById("adminWhatsAppNumber").value =
            settings.whatsappNumber ? `+${settings.whatsappNumber}` : "";
        adminSettingsMessage.textContent = settings.whatsappNumber
            ? "WhatsApp number saved."
            : "WhatsApp number removed.";
    } catch (error) {
        adminSettingsMessage.textContent = error.message;
    } finally {
        submitButton.disabled = false;
    }
});

adminLoginForm.addEventListener("submit", async event => {
    event.preventDefault();
    adminLoginMessage.textContent = "";
    const submitButton = adminLoginForm.querySelector("button[type='submit']");
    submitButton.disabled = true;

    try {
        const formData = new FormData(adminLoginForm);
        await apiRequest("/api/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                username: formData.get("username"),
                password: formData.get("password")
            })
        });
        adminLoginForm.reset();
        setAuthenticated(true);
    } catch (error) {
        adminLoginMessage.textContent = error.message;
    } finally {
        submitButton.disabled = false;
    }
});

document.getElementById("adminLogout").addEventListener("click", async () => {
    try {
        await apiRequest("/api/logout", { method: "POST" });
        setAuthenticated(false);
        adminProductMessage.textContent = "";
        adminViewStore.hidden = true;
        clearProductImagePreview();
    } catch (error) {
        adminProductMessage.textContent = error.message;
    }
});

document.getElementById("adminProductForm").addEventListener("submit", async event => {
    event.preventDefault();
    adminProductMessage.textContent = "";
    adminViewStore.hidden = true;
    const form = event.currentTarget;
    const submitButton = form.querySelector("button[type='submit']");
    const formData = new FormData(form);
    const imageFile = formData.get("image");
    submitButton.disabled = true;

    try {
        if (!(imageFile instanceof File) || imageFile.size === 0) {
            throw new Error("Choose a product photo first.");
        }

        if (imageFile.size > maxImageBytes) {
            throw new Error("Photo must be 5 MB or smaller.");
        }

        await apiRequest("/api/products", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                name: formData.get("name"),
                price: Number(formData.get("price")),
                category: formData.get("category"),
                badge: formData.get("badge"),
                image: await fileToDataUrl(imageFile)
            })
        });
        form.reset();
        clearProductImagePreview();
        adminProductMessage.textContent = "Product added and saved.";
        adminViewStore.hidden = false;
    } catch (error) {
        adminProductMessage.textContent = error.message;
    } finally {
        submitButton.disabled = false;
    }
});

apiRequest("/api/session")
    .then(session => setAuthenticated(session.authenticated))
    .catch(error => {
        adminLoginMessage.textContent = error.message;
    });
