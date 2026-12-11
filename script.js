
// PRODUCT DATA
const products = [];

// STATE
let cart = [];
let wishlist = [];
let currentFilter = "all";

// ELEMENTS
const productGrid = document.getElementById("productGrid");
const cartDrawer = document.getElementById("cartDrawer");
const overlay = document.getElementById("overlay");
const cartItems = document.getElementById("cartItems");
const addConfirmationDialog = document.getElementById("addConfirmationDialog");

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "\"": "&quot;",
        "'": "&#39;"
    })[character]);
}

// DISPLAY PRODUCTS
function displayProducts(list = products) {
    productGrid.innerHTML = "";

    if (list.length === 0) {
        productGrid.innerHTML = "<p>No products found.</p>";
        return;
    }

    list.forEach(product => {
        const liked = wishlist.includes(product.id);

        const card = document.createElement("div");
        card.className = "product-card";

        card.innerHTML = `
            <div class="product-image">
                <img src="${escapeHTML(product.image)}" alt="${escapeHTML(product.name)}" loading="lazy">

                ${product.badge
                ? `<span class="product-badge">${escapeHTML(product.badge)}</span>`
                : ""}

                <button class="wishlist-btn ${liked ? "liked" : ""}"
                    data-wishlist="${product.id}"
                    aria-label="Add ${escapeHTML(product.name)} to wishlist">
                    <i class="${liked ? "fa-solid" : "fa-regular"} fa-heart"></i>
                </button>
            </div>

            <div class="product-details">
                <h3>${escapeHTML(product.name)}</h3>
                <p class="product-price">₹${product.price.toLocaleString("en-IN")}</p>

                <select class="product-size" id="size-${product.id}">
                    <option value="">SELECT SIZE</option>
                    <option value="S">S</option>
                    <option value="M">M</option>
                    <option value="L">L</option>
                    <option value="XL">XL</option>
                </select>

                <button class="add-btn" data-add="${product.id}">
                    ADD TO CART +
                </button>
            </div>
        `;

        productGrid.appendChild(card);
    });

    setupSectionReveal();
}

// FILTER PRODUCTS
document.querySelectorAll(".filter-btn").forEach(button => {
    button.addEventListener("click", () => {
        document.querySelectorAll(".filter-btn").forEach(btn =>
            btn.classList.remove("active")
        );

        button.classList.add("active");

        currentFilter = button.dataset.filter;

        const filtered = currentFilter === "all"
            ? products
            : products.filter(p => p.category === currentFilter);

        displayProducts(filtered);
    });
});

// CATEGORY CARDS
document.querySelectorAll(".category-card").forEach(card => {
    card.addEventListener("click", () => {
        currentFilter = card.dataset.category;

        document.querySelectorAll(".filter-btn").forEach(btn => {
            btn.classList.toggle(
                "active",
                btn.dataset.filter === currentFilter
            );
        });

        displayProducts(
            products.filter(p => p.category === currentFilter)
        );
    });
});

// ADD TO CART AND WISHLIST
productGrid.addEventListener("click", event => {
    const addButton = event.target.closest("[data-add]");
    const wishButton = event.target.closest("[data-wishlist]");

    if (addButton) {
        const id = Number(addButton.dataset.add);
        const product = products.find(p => p.id === id);
        const size = document.getElementById(`size-${id}`).value;

        if (!size) {
            showToast("Please select a size first!");
            return;
        }

        const existing = cart.find(
            item => item.id === id && item.size === size
        );

        if (existing) {
            existing.quantity++;
        } else {
            cart.push({
                ...product,
                size,
                quantity: 1
            });
        }

        updateCart();
        document.getElementById("addedProductImage").src = product.image;
        document.getElementById("addedProductImage").alt = product.name;
        document.getElementById("addConfirmationTitle").textContent = product.name;
        document.getElementById("addedProductPrice").textContent =
            `₹${product.price.toLocaleString("en-IN")} · Size ${size}`;
        addConfirmationDialog.showModal();
    }

    if (wishButton) {
        const id = Number(wishButton.dataset.wishlist);

        if (wishlist.includes(id)) {
            wishlist = wishlist.filter(item => item !== id);
            showToast("Removed from wishlist");
        } else {
            wishlist.push(id);
            showToast("Added to wishlist!");
        }

        const visible = currentFilter === "all"
            ? products
            : products.filter(p => p.category === currentFilter);

        displayProducts(visible);
    }
});

document.getElementById("addConfirmationClose").addEventListener("click", () => {
    addConfirmationDialog.close();
});

document.getElementById("moreProductsButton").addEventListener("click", () => {
    addConfirmationDialog.close();
    document.getElementById("shop").scrollIntoView({ behavior: "smooth" });
});

document.getElementById("viewBagButton").addEventListener("click", () => {
    addConfirmationDialog.close();
    openCart();
});

// UPDATE CART
function updateCart() {
    const totalItems = cart.reduce(
        (sum, item) => sum + item.quantity, 0
    );

    const totalPrice = cart.reduce(
        (sum, item) => sum + item.price * item.quantity, 0
    );

    document.getElementById("cartCount").textContent = totalItems;
    document.getElementById("mobileCartCount").textContent = totalItems;
    document.getElementById("drawerCount").textContent = totalItems;
    document.getElementById("cartTotal").textContent =
        "₹" + totalPrice.toLocaleString("en-IN");

    if (cart.length === 0) {
        cartItems.innerHTML =
            '<p class="empty-cart">Your bag is currently empty.</p>';
        return;
    }

    cartItems.innerHTML = cart.map(item => `
        <div class="cart-item">
            <img src="${escapeHTML(item.image)}" alt="${escapeHTML(item.name)}">

            <div>
                <h4>${escapeHTML(item.name)}</h4>
                <p>Size: ${item.size}</p>
                <p>₹${item.price.toLocaleString("en-IN")}</p>

                <div class="quantity-control">
                    <button data-minus="${item.id}" data-size="${item.size}">−</button>
                    <span>${item.quantity}</span>
                    <button data-plus="${item.id}" data-size="${item.size}">+</button>
                </div>
            </div>

            <button data-remove="${item.id}" data-size="${item.size}">
                REMOVE
            </button>
        </div>
    `).join("");
}

// CART QUANTITY AND REMOVE
cartItems.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;

    const id = Number(
        button.dataset.plus ||
        button.dataset.minus ||
        button.dataset.remove
    );

    const size = button.dataset.size;

    const item = cart.find(
        p => p.id === id && p.size === size
    );

    if (!item) return;

    if (button.dataset.plus) {
        item.quantity++;
    }

    if (button.dataset.minus) {
        item.quantity--;

        if (item.quantity <= 0) {
            cart = cart.filter(p => p !== item);
        }
    }

    if (button.dataset.remove) {
        cart = cart.filter(p => p !== item);
    }

    updateCart();
});

// OPEN AND CLOSE CART
function openCart() {
    cartDrawer.classList.add("show");
    overlay.classList.add("show");
}

function closeCart() {
    cartDrawer.classList.remove("show");
    overlay.classList.remove("show");
}

document.getElementById("cartToggle").addEventListener("click", openCart);
document.getElementById("mobileCartToggle").addEventListener("click", openCart);
document.getElementById("closeCart").addEventListener("click", closeCart);
overlay.addEventListener("click", closeCart);

// WISHLIST NAVIGATION
function showWishlist() {
    const favoriteProducts = products.filter(
        p => wishlist.includes(p.id)
    );

    document.querySelectorAll(".filter-btn").forEach(btn =>
        btn.classList.remove("active")
    );

    displayProducts(favoriteProducts);
    document.getElementById("shop").scrollIntoView({
        behavior: "smooth"
    });

    showToast(`${wishlist.length} products in your wishlist`);
}

document.getElementById("wishlistNav").addEventListener("click", showWishlist);
document.getElementById("mobileWishlistNav").addEventListener("click", showWishlist);

// SEARCH
const searchBar = document.getElementById("searchBar");

document.getElementById("searchToggle").addEventListener("click", () => {
    searchBar.classList.toggle("show");

    if (searchBar.classList.contains("show")) {
        document.getElementById("searchInput").focus();
    }
});

function searchProducts() {
    const query = document.getElementById("searchInput")
        .value.toLowerCase().trim();

    const result = products.filter(product =>
        product.name.toLowerCase().includes(query) ||
        product.category.toLowerCase().includes(query)
    );

    document.querySelectorAll(".filter-btn").forEach(btn =>
        btn.classList.remove("active")
    );

    displayProducts(result);

    document.getElementById("shop").scrollIntoView({
        behavior: "smooth"
    });
}

document.getElementById("searchButton")
    .addEventListener("click", searchProducts);

document.getElementById("searchInput")
    .addEventListener("keydown", event => {
        if (event.key === "Enter") searchProducts();
    });

// MOBILE MENU
const menuToggle = document.getElementById("menuToggle");
const navLinks = document.getElementById("navLinks");

menuToggle.addEventListener("click", () => {
    navLinks.classList.toggle("open");

    menuToggle.innerHTML = navLinks.classList.contains("open")
        ? '<i class="fa-solid fa-xmark"></i>'
        : '<i class="fa-solid fa-bars"></i>';
});

navLinks.querySelectorAll("a").forEach(link => {
    link.addEventListener("click", () => {
        navLinks.classList.remove("open");
        menuToggle.innerHTML = '<i class="fa-solid fa-bars"></i>';
    });
});

// NEWSLETTER
document.getElementById("newsletterForm")
    .addEventListener("submit", event => {
        event.preventDefault();

        const email = document.getElementById("newsletterEmail").value;

        document.getElementById("newsletterMessage").textContent =
            "Thank you for joining the AESTHETIC community!";

        event.target.reset();
    });

// CHECKOUT
const checkoutDialog = document.getElementById("checkoutDialog");
const checkoutForm = document.getElementById("checkoutForm");
const checkoutMessage = document.getElementById("checkoutMessage");
const checkoutSuccess = document.getElementById("checkoutSuccess");
const whatsappOrderLink = document.getElementById("whatsappOrderLink");

function renderCheckoutSummary() {
    const summaryItems = document.getElementById("checkoutSummaryItems");
    summaryItems.replaceChildren();

    cart.forEach(item => {
        const row = document.createElement("li");
        const lineTotal = item.price * item.quantity;
        row.textContent = `${item.name} × ${item.quantity} (${item.size}) — ₹${lineTotal.toLocaleString("en-IN")}`;
        summaryItems.appendChild(row);
    });

    const total = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
    document.getElementById("checkoutSummaryTotal").textContent =
        "₹" + total.toLocaleString("en-IN");
}

document.getElementById("checkoutButton").addEventListener("click", () => {
    if (cart.length === 0) {
        showToast("Your shopping bag is empty!");
        return;
    }

    closeCart();
    checkoutForm.reset();
    checkoutForm.hidden = false;
    checkoutSuccess.hidden = true;
    checkoutMessage.textContent = "";
    whatsappOrderLink.hidden = true;
    whatsappOrderLink.removeAttribute("href");
    renderCheckoutSummary();
    checkoutDialog.showModal();
});

document.getElementById("checkoutClose").addEventListener("click", () => {
    checkoutDialog.close();
});

document.getElementById("finishCheckout").addEventListener("click", () => {
    checkoutDialog.close();
});

checkoutForm.addEventListener("submit", async event => {
    event.preventDefault();
    checkoutMessage.textContent = "";
    const submitButton = checkoutForm.querySelector("button[type='submit']");
    const formData = new FormData(checkoutForm);
    const customer = {
        name: formData.get("name"),
        phone: formData.get("phone"),
        email: formData.get("email"),
        address: formData.get("address"),
        city: formData.get("city"),
        state: formData.get("state"),
        pincode: formData.get("pincode")
    };
    submitButton.disabled = true;

    try {
        const settings = await apiRequest("/api/store-settings");
        if (!settings || typeof settings.whatsappNumber !== "string" ||
            (settings.whatsappNumber && !/^\d{8,15}$/.test(settings.whatsappNumber))) {
            throw new Error("The store WhatsApp number is invalid. Please contact the store admin.");
        }

        const order = await apiRequest("/api/orders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                customer,
                items: cart.map(item => ({
                    id: item.id,
                    size: item.size,
                    quantity: item.quantity
                })),
                consent: formData.get("consent") === "on"
            })
        });

        const orderDetails = [
            "New order for AESTHETIC",
            `Order: ${order.orderNumber}`,
            "",
            "Customer details:",
            `Name: ${customer.name}`,
            `Phone: ${customer.phone}`,
            `Email: ${customer.email}`,
            `Address: ${customer.address}`,
            `City: ${customer.city}`,
            `State: ${customer.state}`,
            `PIN code: ${customer.pincode}`,
            "",
            "Products:",
            ...cart.map(item =>
                `${item.name} · Size ${item.size} × ${item.quantity} — ₹${(item.price * item.quantity).toLocaleString("en-IN")}`
            ),
            "",
            `Total: ₹${order.total.toLocaleString("en-IN")}`
        ].join("\n");

        cart = [];
        updateCart();
        checkoutForm.reset();
        checkoutForm.hidden = true;
        checkoutSuccess.hidden = false;
        if (settings.whatsappNumber) {
            whatsappOrderLink.href =
                `https://wa.me/${settings.whatsappNumber}?text=${encodeURIComponent(orderDetails)}`;
            whatsappOrderLink.hidden = false;
            document.getElementById("checkoutSuccessMessage").textContent =
                `Order ${order.orderNumber} received. Tap below to send the order details to the store admin on WhatsApp.`;
        } else {
            document.getElementById("checkoutSuccessMessage").textContent =
                `Order ${order.orderNumber} received, but the store admin has not set a WhatsApp number yet.`;
        }
    } catch (error) {
        checkoutMessage.textContent = error.message;
    } finally {
        submitButton.disabled = false;
    }
});

// TOAST MESSAGE
let toastTimeout;

function showToast(message) {
    const toast = document.getElementById("toast");

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(() => {
        toast.classList.remove("show");
    }, 2500);
}

// API
async function apiRequest(url, options = {}) {
    let response;
    try {
        response = await fetch(url, {
            credentials: "same-origin",
            ...options
        });
    } catch {
        throw new Error("Store server is unreachable. Start it with npm start, then open the address shown in the terminal.");
    }

    const contentType = response.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("application/json")) {
        throw new Error("Store API was not found. Start it with npm start and open its address, not Live Server.");
    }

    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error("Store API returned invalid JSON. Restart the Node server with npm start.");
    }

    if (!response.ok) {
        throw new Error(result.error || "The request could not be completed.");
    }

    return result;
}

async function loadProducts() {
    productGrid.innerHTML = "<p>Loading products...</p>";

    let loadedProducts;
    try {
        loadedProducts = await apiRequest("/api/products");
    } catch (apiError) {
        try {
            const seedResponse = await fetch("data/products.json", { cache: "no-store" });
            if (!seedResponse.ok) throw new Error("Seed product file was not found.");
            loadedProducts = await seedResponse.json();
        } catch {
            throw apiError;
        }
    }

    if (!Array.isArray(loadedProducts)) {
        throw new Error("The server returned invalid product data.");
    }

    products.splice(0, products.length, ...loadedProducts);
    displayProducts();
    setupSectionReveal();
}

// INITIALIZE
loadProducts().catch(error => {
    productGrid.innerHTML = "<p>Products could not be loaded. Start the store server and refresh.</p>";
    console.error(error);
});
updateCart();

// SUBTLE SECTION REVEAL
let revealObserver = null;

function setupSectionReveal() {
    if (!("IntersectionObserver" in window) ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    if (!revealObserver) {
        revealObserver = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                entry.target.classList.add("visible");
                revealObserver.unobserve(entry.target);
            });
        }, { threshold: 0.12 });
    }

    const revealTargets = document.querySelectorAll(
        ".section-heading, .category-card, .product-card, .about-image, .about-content, .review-card, .value-item"
    );

    revealTargets.forEach(target => {
        if (!target.classList.contains("reveal")) {
            target.classList.add("reveal");
        }

        if (!target.classList.contains("visible")) {
            revealObserver.observe(target);
        }
    });
}

setupSectionReveal();

// IMAGE SLIDER
const imageSlider = document.getElementById("imageSlider");

if (imageSlider) {
    const sliderTrack = imageSlider.querySelector(".slider-track");
    const sliderSlides = [...imageSlider.querySelectorAll(".slider-slide")];
    const sliderDots = [...imageSlider.querySelectorAll(".slider-dot")];
    const prefersReducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    ).matches;
    let activeSlide = 0;
    let sliderInterval;
    let pointerStartX = null;

    function showSlide(index) {
        activeSlide = (index + sliderSlides.length) % sliderSlides.length;
        sliderTrack.style.transform = `translateX(-${activeSlide * 100}%)`;

        sliderDots.forEach((dot, dotIndex) => {
            const isActive = dotIndex === activeSlide;
            dot.classList.toggle("active", isActive);

            if (isActive) {
                dot.setAttribute("aria-current", "true");
            } else {
                dot.removeAttribute("aria-current");
            }
        });
    }

    function stopSlider() {
        clearInterval(sliderInterval);
    }

    function startSlider() {
        stopSlider();

        if (!prefersReducedMotion) {
            sliderInterval = setInterval(() => {
                showSlide(activeSlide + 1);
            }, 5000);
        }
    }

    function goToSlide(index) {
        showSlide(index);
        startSlider();
    }

    function finishSwipe(clientX) {
        if (pointerStartX === null) return;

        const swipeDistance = clientX - pointerStartX;
        pointerStartX = null;

        if (Math.abs(swipeDistance) > 50) {
            showSlide(activeSlide + (swipeDistance < 0 ? 1 : -1));
        }

        startSlider();
    }

    sliderDots.forEach((dot, index) => {
        dot.addEventListener("click", () => goToSlide(index));
    });

    imageSlider.addEventListener("touchstart", event => {
        if (event.touches.length !== 1) return;
        pointerStartX = event.touches[0].clientX;
        stopSlider();
    }, { passive: true });

    imageSlider.addEventListener("touchend", event => {
        finishSwipe(event.changedTouches[0].clientX);
    }, { passive: true });

    imageSlider.addEventListener("touchcancel", () => {
        pointerStartX = null;
        startSlider();
    });

    imageSlider.addEventListener("mousedown", event => {
        if (event.button !== 0) return;
        pointerStartX = event.clientX;
        stopSlider();
    });

    imageSlider.addEventListener("mouseup", event => {
        finishSwipe(event.clientX);
    });

    imageSlider.addEventListener("mouseenter", stopSlider);
    imageSlider.addEventListener("mouseleave", startSlider);
    imageSlider.addEventListener("focusin", stopSlider);
    imageSlider.addEventListener("focusout", event => {
        if (!imageSlider.contains(event.relatedTarget)) {
            startSlider();
        }
    });

    showSlide(0);
    startSlider();
}
