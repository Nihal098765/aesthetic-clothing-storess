const registerForm = document.getElementById("registerForm");
const customerLoginForm = document.getElementById("customerLoginForm");
const customerProfile = document.getElementById("customerProfile");
const registerMessage = document.getElementById("registerMessage");
const customerLoginMessage = document.getElementById("customerLoginMessage");
const customerPhoneMessage = document.getElementById("customerPhoneMessage");
const registerTitle = document.getElementById("registerTitle");
const accountPageDescription = document.getElementById("accountPageDescription");
const showLoginPrompt = document.getElementById("showLoginPrompt");
const showRegisterPrompt = document.getElementById("showRegisterPrompt");

async function apiRequest(url, options = {}) {
    let response;
    try {
        response = await fetch(url, {
            credentials: "same-origin",
            ...options
        });
    } catch {
        throw new Error("Store server is not running. Double-click start-store.bat in the project folder, then open http://127.0.0.1:3003/register.html.");
    }

    const contentType = response.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("application/json")) {
        throw new Error("Store API not found. Start the project with start-store.bat and open the page at http://127.0.0.1:3003/register.html, not Live Server.");
    }

    let result;
    try {
        result = await response.json();
    } catch {
        throw new Error("Store API returned an invalid response. Restart the store server and try again.");
    }

    if (!response.ok) {
        throw new Error(result.error || "The request could not be completed.");
    }
    return result;
}

function showRegisterForm() {
    registerTitle.textContent = "CREATE YOUR ACCOUNT";
    accountPageDescription.textContent = "Join the community. Your next favourite fit starts here.";
    registerForm.hidden = false;
    customerLoginForm.hidden = true;
    customerProfile.hidden = true;
    showLoginPrompt.hidden = false;
    showRegisterPrompt.hidden = true;
    registerMessage.textContent = "";
    registerMessage.classList.remove("register-success");
    customerLoginMessage.textContent = "";
    customerLoginMessage.classList.remove("register-success");
}

function showLoginForm() {
    registerTitle.textContent = "WELCOME BACK";
    accountPageDescription.textContent = "Sign in with your phone number and password.";
    registerForm.hidden = true;
    customerLoginForm.hidden = false;
    customerProfile.hidden = true;
    showLoginPrompt.hidden = true;
    showRegisterPrompt.hidden = false;
    registerMessage.textContent = "";
    customerLoginMessage.textContent = "";
    customerLoginMessage.classList.remove("register-success");
}

function showCustomerProfile(user) {
    registerForm.hidden = true;
    customerLoginForm.hidden = true;
    customerProfile.hidden = false;
    showLoginPrompt.hidden = true;
    showRegisterPrompt.hidden = true;
    registerTitle.textContent = "MY ACCOUNT";
    accountPageDescription.textContent = "Your AESTHETIC account details.";
    document.getElementById("customerProfileName").textContent = user.name;
    document.getElementById("customerProfileEmail").textContent = user.email;
    document.getElementById("customerProfilePhone").textContent = user.phone
        ? `Phone: +${user.phone}`
        : "Phone number not added yet.";
    document.getElementById("customerPhone").value = user.phone ? `+${user.phone}` : "";
    customerLoginMessage.textContent = "";
    customerPhoneMessage.textContent = "";
    customerPhoneMessage.classList.remove("register-success");
}

document.getElementById("showLoginButton").addEventListener("click", showLoginForm);
document.getElementById("showRegisterButton").addEventListener("click", showRegisterForm);

registerForm.addEventListener("submit", async event => {
    event.preventDefault();
    registerMessage.textContent = "";
    registerMessage.classList.remove("register-success");

    const formData = new FormData(registerForm);
    const password = formData.get("password");
    const confirmPassword = formData.get("confirmPassword");
    if (password !== confirmPassword) {
        registerMessage.textContent = "Passwords do not match.";
        return;
    }

    const submitButton = registerForm.querySelector("button[type='submit']");
    submitButton.disabled = true;

    try {
        await apiRequest("/api/register", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                name: formData.get("name"),
                phone: formData.get("phone"),
                email: formData.get("email"),
                password,
                terms: formData.get("terms") === "on"
            })
        });

        registerForm.reset();
        showLoginForm();
        customerLoginMessage.textContent = "Account created. Sign in with your phone number and password.";
        customerLoginMessage.classList.add("register-success");
    } catch (error) {
        registerMessage.classList.remove("register-success");
        registerMessage.textContent = error.message;
    } finally {
        submitButton.disabled = false;
    }
});

customerLoginForm.addEventListener("submit", async event => {
    event.preventDefault();
    customerLoginMessage.textContent = "";
    customerLoginMessage.classList.remove("register-success");
    const submitButton = customerLoginForm.querySelector("button[type='submit']");
    submitButton.disabled = true;

    try {
        const formData = new FormData(customerLoginForm);
        const result = await apiRequest("/api/customer/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                phone: formData.get("phone"),
                password: formData.get("password")
            })
        });
        customerLoginForm.reset();
        showCustomerProfile(result.user);
    } catch (error) {
        customerLoginMessage.textContent = error.message;
    } finally {
        submitButton.disabled = false;
    }
});

document.getElementById("customerPhoneForm").addEventListener("submit", async event => {
    event.preventDefault();
    customerPhoneMessage.textContent = "";
    customerPhoneMessage.classList.remove("register-success");
    const form = event.currentTarget;
    const submitButton = form.querySelector("button[type='submit']");
    submitButton.disabled = true;

    try {
        const formData = new FormData(form);
        const result = await apiRequest("/api/customer/phone", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ phone: formData.get("phone") })
        });
        document.getElementById("customerPhone").value = `+${result.phone}`;
        document.getElementById("customerProfilePhone").textContent = `Phone: +${result.phone}`;
        window.location.assign("INDEX.html");
    } catch (error) {
        customerPhoneMessage.textContent = error.message;
    } finally {
        submitButton.disabled = false;
    }
});

document.getElementById("customerLogout").addEventListener("click", async () => {
    try {
        await apiRequest("/api/customer/logout", { method: "POST" });
        showLoginForm();
    } catch (error) {
        customerPhoneMessage.textContent = error.message;
    }
});

apiRequest("/api/customer/session")
    .then(session => {
        if (session.authenticated && session.user) {
            showCustomerProfile(session.user);
        }
    })
    .catch(error => {
        registerMessage.textContent = error.message;
    });
