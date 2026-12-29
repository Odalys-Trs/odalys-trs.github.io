const ADMIN_SESSION_KEY = 'odg_admin_session';
const ADMIN_STATE = {
    token: '',
    products: [],
    banners: [],
    orders: [],
    customers: [],
    config: {}
};

async function adminRequest(action, payload, token) {
    const request = Object.assign({}, payload || {}, {
        action,
        adminToken: token === undefined ? ADMIN_STATE.token : token
    });
    const response = await fetch(API_BASE, {
        method: 'POST',
        body: JSON.stringify(request)
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!data || data.success !== true) {
        const error = new Error(data && data.error ? data.error : 'Respuesta inválida del servidor');
        if (/acceso administrativo no autorizado/i.test(error.message)) clearAdminSession();
        throw error;
    }
    return data;
}

function adminEscape(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
}

function adminPrice(value) {
    const amount = Number(value);
    return `${adminEscape(ADMIN_STATE.config.currency || '$')}${(Number.isFinite(amount) ? amount : 0).toFixed(2)}`;
}

function adminToast(message, error) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.toggle('admin-toast-error', Boolean(error));
    toast.classList.add('show');
    window.clearTimeout(adminToast.timer);
    adminToast.timer = window.setTimeout(() => toast.classList.remove('show'), 3000);
}

function showLogin(message) {
    const screen = document.getElementById('login-screen');
    const container = document.getElementById('admin-container');
    const label = document.getElementById('login-message');
    if (container) container.replaceChildren();
    if (screen) screen.style.display = 'flex';
    if (label) {
        label.textContent = message || '';
        label.style.display = message ? 'block' : 'none';
    }
}

function hideLogin() {
    const screen = document.getElementById('login-screen');
    if (screen) screen.style.display = 'none';
}

async function handleAdminLogin(event) {
    event.preventDefault();
    const button = document.getElementById('login-btn');
    const username = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-pwd').value;
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = 'Verificando…';
    try {
        const result = await adminRequest('adminLogin', { username, password }, '');
        if (!result.sessionToken) throw new Error('El servidor no devolvió una sesión válida');
        ADMIN_STATE.token = result.sessionToken;
        sessionStorage.setItem(ADMIN_SESSION_KEY, result.sessionToken);
        document.getElementById('login-pwd').value = '';
        await mountAdminPanel();
    } catch (error) {
        console.error('No se pudo iniciar sesión en Admin:', error);
        showLogin(error.message);
    } finally {
        button.disabled = false;
        button.textContent = originalText;
    }
}

async function startAdmin() {
    document.getElementById('login-form')?.addEventListener('submit', handleAdminLogin);
    try {
        ADMIN_STATE.token = sessionStorage.getItem(ADMIN_SESSION_KEY) || '';
    } catch (error) {
        console.error('No se pudo recuperar la sesión Admin:', error);
        ADMIN_STATE.token = '';
    }
    if (ADMIN_STATE.token) {
        try {
            await adminRequest('checkAdminSession');
            await mountAdminPanel();
            return;
        } catch (error) {
            console.warn('La sesión Admin expiró:', error);
            clearAdminSession();
        }
    }
    showLogin();
}

async function mountAdminPanel() {
    const template = document.getElementById('admin-template');
    const container = document.getElementById('admin-container');
    if (!template || !container) throw new Error('No se encontró la plantilla del panel Admin');
    container.replaceChildren(template.content.cloneNode(true));
    hideLogin();
    bindAdminForms();
    await loadAdminData();
}

function bindAdminForms() {
    document.getElementById('admin-form')?.addEventListener('submit', saveProductForm);
    document.getElementById('banner-form')?.addEventListener('submit', saveBannerForm);
    document.getElementById('order-form')?.addEventListener('submit', saveManualOrder);
    document.getElementById('store-settings-form')?.addEventListener('submit', saveStoreSettings);
    document.getElementById('rate-settings-form')?.addEventListener('submit', saveRateSettings);
    document.getElementById('payment-form')?.addEventListener('submit', savePayment);
    document.getElementById('cfg-bg-volume')?.addEventListener('input', event => {
        document.getElementById('cfg-volume-label').textContent = `${event.target.value}%`;
    });
}

async function loadAdminData() {
    const requests = [
        ['products', adminRequest('getProducts')],
        ['banners', adminRequest('getBanners')],
        ['config', adminRequest('getConfig')],
        ['orders', adminRequest('getOrders')],
        ['customers', adminRequest('getCustomers')]
    ];
    const results = await Promise.allSettled(requests.map(entry => entry[1]));
    results.forEach((result, index) => {
        const key = requests[index][0];
        if (result.status === 'rejected') {
            console.error(`No se pudo cargar ${key}:`, result.reason);
            adminToast(`No se pudo cargar ${key}`, true);
            return;
        }
        ADMIN_STATE[key] = key === 'config'
            ? result.value
            : result.value[key] || [];
    });
    ADMIN_STATE.config.departments = Array.isArray(ADMIN_STATE.config.departments)
        ? ADMIN_STATE.config.departments : [];
    ADMIN_STATE.config.categories = Array.isArray(ADMIN_STATE.config.categories)
        ? ADMIN_STATE.config.categories : [];
    renderAdminData();
}

function renderAdminData() {
    populateProductSelects();
    renderAdminTable();
    renderAdminBanners();
    renderAdminOrders();
    renderAdminCustomers();
    renderAdminDashboard();
    fillStoreSettings();
    renderClassificationChips();
}

function productDepartments() {
    return [...new Set([...ADMIN_STATE.config.departments, ...ADMIN_STATE.products.map(p => p.department)]
        .map(value => String(value || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
}

function productCategories() {
    return [...new Set([...ADMIN_STATE.config.categories, ...ADMIN_STATE.products.map(p => p.category)]
        .map(value => String(value || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
}

function populateSelect(select, values, selected) {
    if (!select) return;
    const options = [...new Set([...values, selected].filter(Boolean))];
    select.innerHTML = options.map(value =>
        `<option value="${adminEscape(value)}">${adminEscape(value)}</option>`
    ).join('');
    if (selected) select.value = selected;
}

function populateProductSelects(selectedDepartment, selectedCategory) {
    populateSelect(document.getElementById('p-dept'), productDepartments(), selectedDepartment);
    populateSelect(document.getElementById('p-cat'), productCategories(), selectedCategory);
}

function renderAdminTable() {
    const tbody = document.getElementById('admin-tbody');
    if (!tbody) return;
    tbody.innerHTML = ADMIN_STATE.products.map(product => `
        <tr>
            <td>${product.icon && /^https?:\/\//i.test(product.icon)
                ? `<img src="${adminEscape(product.icon)}" alt="" style="width:42px;height:42px;object-fit:cover;border-radius:8px;">`
                : adminEscape(product.icon || '📦')}</td>
            <td>${adminEscape(product.name)}</td>
            <td>${adminPrice(product.price)}</td>
            <td>${adminEscape(product.department)} · ${adminEscape(product.category)}
                <br>Stock: ${Number(product.stock) || 0}${product.featured ? ' · Destacado' : ''}</td>
            <td class="admin-row-actions">
                <button type="button" class="icon-btn" data-edit-product="${adminEscape(product.id)}" aria-label="Editar producto"><i class="ph ph-pencil-simple"></i></button>
                <button type="button" class="icon-btn" data-toggle-featured="${adminEscape(product.id)}" aria-label="Cambiar destacado"><i class="ph ${product.featured ? 'ph-fill' : 'ph'} ph-star"></i></button>
                <button type="button" class="icon-btn" data-delete-product="${adminEscape(product.id)}" aria-label="Eliminar producto"><i class="ph ph-trash"></i></button>
            </td>
        </tr>`).join('');
    tbody.querySelectorAll('[data-edit-product]').forEach(button =>
        button.addEventListener('click', () => editProduct(button.dataset.editProduct)));
    tbody.querySelectorAll('[data-toggle-featured]').forEach(button =>
        button.addEventListener('click', () => toggleFeatured(button.dataset.toggleFeatured)));
    tbody.querySelectorAll('[data-delete-product]').forEach(button =>
        button.addEventListener('click', () => deleteProduct(button.dataset.deleteProduct)));
}

function renderAdminBanners() {
    const tbody = document.getElementById('banners-tbody');
    if (!tbody) return;
    tbody.innerHTML = ADMIN_STATE.banners.map(banner => `
        <tr>
            <td>${banner.imageUrl
                ? `<img src="${adminEscape(banner.imageUrl)}" alt="" style="width:80px;height:48px;object-fit:cover;border-radius:8px;">`
                : '—'}</td>
            <td><strong>${adminEscape(banner.title)}</strong><br>${adminEscape(banner.subtitle || '')}</td>
            <td>${banner.active ? 'Activo' : 'Inactivo'}</td>
            <td><button type="button" class="submit-btn" data-toggle-banner="${adminEscape(banner.id)}">${banner.active ? 'Ocultar' : 'Activar'}</button></td>
        </tr>`).join('');
    tbody.querySelectorAll('[data-toggle-banner]').forEach(button =>
        button.addEventListener('click', () => toggleBanner(button.dataset.toggleBanner)));
}

function renderAdminOrders() {
    const tbody = document.getElementById('orders-tbody');
    if (!tbody) return;
    const statusLabels = { pending: 'Pendiente', active: 'Apartado', approved: 'Aprobada', delivered: 'Entregada' };
    tbody.innerHTML = ADMIN_STATE.orders.map(order => `
        <tr>
            <td>${statusLabels[order.status] || adminEscape(order.status || 'Pendiente')}</td>
            <td>${adminEscape(order.client)}</td>
            <td>${adminEscape(order.detail)}</td>
            <td>${adminPrice(order.amount)}${Number(order.remainingAmount) > 0
                ? `<br><small>Saldo: ${adminPrice(order.remainingAmount)}</small>` : ''}</td>
            <td>${adminEscape(order.date)}</td>
            <td class="admin-row-actions">
                ${order.orderType === 'apartado' && Number(order.remainingAmount) > 0
                    ? `<button type="button" class="submit-btn" data-payment-order="${adminEscape(order.id)}">Abonar</button>` : ''}
                <select data-order-status="${adminEscape(order.id)}" aria-label="Estado de orden">
                    ${['pending', 'active', 'approved', 'delivered'].map(status =>
                        `<option value="${status}"${order.status === status ? ' selected' : ''}>${statusLabels[status]}</option>`
                    ).join('')}
                </select>
            </td>
        </tr>`).join('');
    tbody.querySelectorAll('[data-payment-order]').forEach(button =>
        button.addEventListener('click', () => openPaymentModal(button.dataset.paymentOrder)));
    tbody.querySelectorAll('[data-order-status]').forEach(select =>
        select.addEventListener('change', () => updateOrder(select.dataset.orderStatus, { status: select.value })));
}

function renderAdminCustomers() {
    const tbody = document.getElementById('customers-tbody');
    if (!tbody) return;
    tbody.innerHTML = ADMIN_STATE.customers.map(customer => `
        <tr>
            <td>${adminEscape(customer.name)}</td>
            <td>${adminEscape(customer.docId)}</td>
            <td>${adminEscape(customer.phone || '—')}</td>
            <td>${adminEscape(customer.address || '—')}</td>
            <td>${adminPrice(customer.totalSpent)}</td>
        </tr>`).join('');
}

function renderAdminDashboard() {
    const set = (id, value) => {
        const element = document.getElementById(id);
        if (element) element.textContent = String(value);
    };
    set('stat-products', ADMIN_STATE.products.length);
    set('stat-orders', ADMIN_STATE.orders.length);
    set('stat-revenue', adminPrice(ADMIN_STATE.orders
        .filter(order => ['approved', 'delivered'].includes(order.status))
        .reduce((sum, order) => sum + Number(order.amount || 0), 0)));
    const delivered = ADMIN_STATE.orders.filter(order => order.status === 'delivered').length;
    set('stat-pending', ADMIN_STATE.orders.filter(order => order.status === 'pending').length);
    set('stat-approved', ADMIN_STATE.orders.filter(order => order.status === 'approved').length);
    set('stat-delivered', delivered);
    const recent = document.getElementById('recent-orders-list');
    if (recent) {
        recent.innerHTML = ADMIN_STATE.orders.slice(-5).reverse().map(order =>
            `<div class="cart-item"><div class="cart-item-details"><h4>${adminEscape(order.client)}</h4><span>${adminEscape(order.date)} · ${adminPrice(order.amount)}</span></div></div>`
        ).join('') || '<p>No hay órdenes registradas.</p>';
    }
    const bestSeller = document.getElementById('stat-top');
    if (bestSeller) bestSeller.textContent = '—';
}

function renderClassificationChips() {
    const render = (id, values) => {
        const container = document.getElementById(id);
        if (!container) return;
        container.innerHTML = values.map(value =>
            `<span class="section-chip">${adminEscape(value)}</span>`
        ).join('') || '<span class="section-chip">Sin valores</span>';
    };
    render('dept-chips', productDepartments());
    render('cat-chips', productCategories());
}

async function readFilesAsBase64(fileList, product) {
    const files = [...fileList];
    if (files.length > 4) throw new Error('Puedes seleccionar hasta 4 imágenes por producto');
    const imageUrls = [];
    for (let index = 0; index < files.length; index++) {
        const file = files[index];
        const imageUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(new Error(`No se pudo leer ${file.name}`));
            reader.onload = async () => {
                try {
                    const data = String(reader.result).split(',')[1] || '';
                    const upload = {
                        fileName: file.name,
                        mimeType: file.type,
                        base64: data
                    };
                    if (product) {
                        upload.productId = product.id;
                        upload.productName = product.name;
                        upload.imageIndex = index + 1;
                    }
                    const result = await adminRequest('uploadAdminImage', upload);
                    resolve(result.imageUrl);
                } catch (error) {
                    reject(error);
                }
            };
            reader.readAsDataURL(file);
        });
        imageUrls.push(imageUrl);
    }
    return imageUrls;
}

async function saveProductForm(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = document.getElementById('p-submit-btn');
    button.disabled = true;
    try {
        let id = document.getElementById('p-id').value;
        const current = ADMIN_STATE.products.find(product => String(product.id) === id);
        const files = document.getElementById('p-image').files;
        const payload = {
            name: document.getElementById('p-name').value.trim(),
            price: Number(document.getElementById('p-price').value),
            department: document.getElementById('p-dept').value,
            category: document.getElementById('p-cat').value,
            stock: Number(document.getElementById('p-stock').value) || 0,
            sizes: document.getElementById('p-sizes').value.split(',').map(value => value.trim()).filter(Boolean),
            colors: document.getElementById('p-colors').value.split(',').map(value => value.trim()).filter(Boolean),
            featured: document.getElementById('p-featured').checked
        };
        let createdBeforeUpload = false;
        try {
            if (!id && files.length) {
                const created = await adminRequest('saveProduct', Object.assign({}, payload, {
                    icon: '📦',
                    images: []
                }));
                id = String(created.id);
                createdBeforeUpload = true;
            }

            const images = files.length
                ? await readFilesAsBase64(files, { id, name: payload.name })
                : (current?.images || []);
            payload.id = id;
            payload.images = images;
            payload.icon = images[0] || current?.icon || document.getElementById('p-icon').value || '📦';
            await adminRequest(
                createdBeforeUpload ? 'updateProduct' : (id ? 'updateProduct' : 'saveProduct'),
                payload
            );
        } catch (error) {
            try {
                if (createdBeforeUpload) {
                    await adminRequest('deleteProduct', { id });
                } else if (id && files.length) {
                    await adminRequest('cleanupProductImages', { id });
                }
            } catch (cleanupError) {
                console.error('No se pudieron limpiar las imágenes cargadas parcialmente:', cleanupError);
                throw new Error(`${error.message}. No se pudo completar la limpieza de las imágenes: ${cleanupError.message}`);
            }
            throw error;
        }

        form.reset();
        document.getElementById('p-id').value = '';
        button.innerHTML = '<i class="ph ph-floppy-disk"></i> Guardar Producto';
        await loadAdminData();
        adminToast(id ? 'Producto actualizado' : 'Producto guardado');
    } catch (error) {
        console.error('No se pudo guardar el producto:', error);
        adminToast(error.message || 'No se pudo guardar el producto', true);
    } finally {
        button.disabled = false;
    }
}

function editProduct(id) {
    const product = ADMIN_STATE.products.find(item => String(item.id) === String(id));
    if (!product) return;
    document.getElementById('p-id').value = product.id;
    document.getElementById('p-name').value = product.name || '';
    document.getElementById('p-price').value = product.price || 0;
    document.getElementById('p-stock').value = product.stock || 0;
    document.getElementById('p-sizes').value = (product.sizes || []).join(', ');
    document.getElementById('p-colors').value = (product.colors || []).join(', ');
    document.getElementById('p-featured').checked = Boolean(product.featured);
    populateProductSelects(product.department, product.category);
    document.getElementById('p-submit-btn').innerHTML = '<i class="ph ph-floppy-disk"></i> Actualizar Producto';
    switchAdminSection('products');
    document.getElementById('admin-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function deleteProduct(id) {
    if (!window.confirm('¿Eliminar este producto del catálogo?')) return;
    try {
        await adminRequest('deleteProduct', { id });
        await loadAdminData();
        adminToast('Producto eliminado');
    } catch (error) {
        console.error('No se pudo eliminar el producto:', error);
        adminToast(error.message || 'No se pudo eliminar el producto', true);
    }
}

async function toggleFeatured(id) {
    const product = ADMIN_STATE.products.find(item => String(item.id) === String(id));
    if (!product) return;
    try {
        await adminRequest('toggleFeatured', { id, featured: Boolean(product.featured) });
        await loadAdminData();
    } catch (error) {
        console.error('No se pudo actualizar el destacado:', error);
        adminToast(error.message || 'No se pudo actualizar el producto', true);
    }
}

async function saveBannerForm(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = document.getElementById('b-submit-btn');
    button.disabled = true;
    try {
        const files = document.getElementById('b-image').files;
        if (!files.length) throw new Error('Selecciona una imagen para el banner');
        const [imageUrl] = await readFilesAsBase64(files);
        await adminRequest('saveBanner', {
            title: document.getElementById('b-title').value.trim(),
            subtitle: document.getElementById('b-subtitle').value.trim(),
            btnText: document.getElementById('b-btn-text').value.trim(),
            imageUrl,
            active: true
        });
        form.reset();
        await loadAdminData();
        adminToast('Banner publicado');
    } catch (error) {
        console.error('No se pudo guardar el banner:', error);
        adminToast(error.message || 'No se pudo guardar el banner', true);
    } finally {
        button.disabled = false;
    }
}

async function toggleBanner(id) {
    const banner = ADMIN_STATE.banners.find(item => String(item.id) === String(id));
    if (!banner) return;
    try {
        await adminRequest('toggleBanner', { id, active: Boolean(banner.active) });
        await loadAdminData();
    } catch (error) {
        console.error('No se pudo actualizar el banner:', error);
        adminToast(error.message || 'No se pudo actualizar el banner', true);
    }
}

async function saveManualOrder(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const total = Number(document.getElementById('o-amount').value);
    const layaway = document.getElementById('o-is-layaway').checked;
    try {
        await adminRequest('saveOrder', {
            client: document.getElementById('o-client').value.trim(),
            amount: total,
            detail: document.getElementById('o-detail').value.trim(),
            date: new Date().toLocaleDateString('es-VE'),
            status: layaway ? 'active' : 'pending',
            orderType: layaway ? 'apartado' : 'completo',
            remainingAmount: layaway ? total : 0,
            payments: []
        });
        form.reset();
        await loadAdminData();
        adminToast('Orden registrada');
    } catch (error) {
        console.error('No se pudo registrar la orden:', error);
        adminToast(error.message || 'No se pudo registrar la orden', true);
    }
}

async function updateOrder(id, updates) {
    try {
        await adminRequest('updateOrder', Object.assign({ id }, updates));
        await loadAdminData();
        adminToast('Orden actualizada');
    } catch (error) {
        console.error('No se pudo actualizar la orden:', error);
        adminToast(error.message || 'No se pudo actualizar la orden', true);
    }
}

function openPaymentModal(id) {
    const order = ADMIN_STATE.orders.find(item => String(item.id) === String(id));
    if (!order) return;
    document.getElementById('pay-order-id').value = order.id;
    document.getElementById('pay-modal-order-id').textContent = order.id;
    document.getElementById('pay-modal-remaining').textContent = adminPrice(order.remainingAmount);
    document.getElementById('pay-amount').max = Number(order.remainingAmount) || 0;
    const history = document.getElementById('payment-history-section');
    const list = document.getElementById('payment-history-list');
    const payments = Array.isArray(order.payments) ? order.payments : [];
    history.style.display = payments.length ? 'block' : 'none';
    list.innerHTML = payments.map(payment =>
        `<div>${adminPrice(payment.amount)} · ${adminEscape(payment.method || '')} · ${adminEscape(payment.reference || '')}</div>`
    ).join('');
    document.getElementById('payment-form-section').style.display = Number(order.remainingAmount) > 0 ? 'block' : 'none';
    document.getElementById('payment-modal').classList.add('active');
}

function closePaymentModal(event) {
    if (event && event.target !== document.getElementById('payment-modal')) return;
    document.getElementById('payment-modal')?.classList.remove('active');
}

async function savePayment(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const id = document.getElementById('pay-order-id').value;
    const order = ADMIN_STATE.orders.find(item => String(item.id) === String(id));
    const amount = Number(document.getElementById('pay-amount').value);
    if (!order || !Number.isFinite(amount) || amount <= 0 || amount > Number(order.remainingAmount)) {
        adminToast('El monto debe ser mayor a cero y no superar el saldo', true);
        return;
    }
    const payments = Array.isArray(order.payments) ? [...order.payments] : [];
    payments.push({
        amount,
        method: document.getElementById('pay-method').value,
        reference: document.getElementById('pay-ref').value.trim(),
        date: new Date().toISOString()
    });
    const remainingAmount = Math.max(0, Number((Number(order.remainingAmount) - amount).toFixed(2)));
    try {
        await updateOrder(id, {
            remainingAmount,
            payments,
            status: remainingAmount === 0 ? 'approved' : 'active'
        });
        closePaymentModal();
        form.reset();
    } catch (error) {
        console.error('No se pudo guardar el abono:', error);
        adminToast(error.message || 'No se pudo guardar el abono', true);
    }
}

function getSettingsPayload() {
    return {
        storeName: document.getElementById('cfg-store-name')?.value.trim() || ADMIN_STATE.config.storeName,
        currency: document.getElementById('cfg-currency')?.value.trim() || ADMIN_STATE.config.currency,
        whatsappNumber: document.getElementById('cfg-whatsapp')?.value.trim() || ADMIN_STATE.config.whatsappNumber,
        themeColor: document.getElementById('cfg-theme-color')?.value || ADMIN_STATE.config.themeColor,
        bgMusic: document.getElementById('cfg-bg-music')?.value.trim() || '',
        bgVolume: Number(document.getElementById('cfg-bg-volume')?.value) || 15,
        rateUsd: document.getElementById('cfg-rate-usd')?.value || '',
        rateEur: document.getElementById('cfg-rate-eur')?.value || '',
        rateManual: '',
        rateActive: 'usd',
        departments: ADMIN_STATE.config.departments,
        categories: ADMIN_STATE.config.categories
    };
}

function fillStoreSettings() {
    const config = ADMIN_STATE.config;
    const fields = {
        'cfg-store-name': config.storeName || '',
        'cfg-currency': config.currency || '$',
        'cfg-whatsapp': config.whatsappNumber || '',
        'cfg-theme-color': config.themeColor || '#D4AF37',
        'cfg-bg-music': config.bgMusic || '',
        'cfg-bg-volume': config.bgVolume || 15,
        'cfg-rate-usd': config.rateUsd || '',
        'cfg-rate-eur': config.rateEur || '',
        'cfg-rate-manual': '',
        'cfg-rate-active': 'usd'
    };
    Object.keys(fields).forEach(id => {
        const element = document.getElementById(id);
        if (element) element.value = fields[id];
    });
    const volume = document.getElementById('cfg-volume-label');
    if (volume) volume.textContent = `${fields['cfg-bg-volume']}%`;
}

async function saveStoreSettings(event) {
    event.preventDefault();
    try {
        ADMIN_STATE.config = Object.assign(ADMIN_STATE.config, getSettingsPayload());
        await adminRequest('saveConfig', ADMIN_STATE.config);
        adminToast('Ajustes guardados');
    } catch (error) {
        console.error('No se pudieron guardar los ajustes:', error);
        adminToast(error.message || 'No se pudieron guardar los ajustes', true);
    }
}

async function saveRateSettings(event) {
    event.preventDefault();
    try {
        ADMIN_STATE.config = Object.assign(ADMIN_STATE.config, getSettingsPayload());
        await adminRequest('saveConfig', ADMIN_STATE.config);
        adminToast('Tasas guardadas');
    } catch (error) {
        console.error('No se pudieron guardar las tasas:', error);
        adminToast(error.message || 'No se pudieron guardar las tasas', true);
    }
}

function addDepartment() {
    const input = document.getElementById('new-dept-input');
    const value = input.value.trim();
    if (!value) return;
    ADMIN_STATE.config.departments = [...new Set([...ADMIN_STATE.config.departments, value])];
    saveClassificationSettings(input);
}

function addCategory() {
    const input = document.getElementById('new-cat-input');
    const value = input.value.trim();
    if (!value) return;
    ADMIN_STATE.config.categories = [...new Set([...ADMIN_STATE.config.categories, value])];
    saveClassificationSettings(input);
}

async function saveClassificationSettings(input) {
    try {
        await adminRequest('saveConfig', ADMIN_STATE.config);
        input.value = '';
        renderClassificationChips();
        populateProductSelects();
        adminToast('Sección guardada');
    } catch (error) {
        console.error('No se pudo guardar la sección:', error);
        adminToast(error.message || 'No se pudo guardar la sección', true);
    }
}

async function uploadMusicFile(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const status = document.getElementById('music-upload-status');
    if (status) status.textContent = 'Subiendo archivo…';
    try {
        const [url] = await readFilesAsBase64([file]);
        document.getElementById('cfg-bg-music').value = url;
        if (status) status.textContent = 'Archivo cargado; guarda los ajustes para aplicarlo.';
    } catch (error) {
        console.error('No se pudo subir la música:', error);
        if (status) status.textContent = error.message;
    }
}

async function syncBCVRate(currency) {
    const status = document.getElementById('rate-sync-status');
    try {
        const result = await adminRequest('syncBCVRates', { currency });
        document.getElementById('cfg-rate-usd').value = result.rateUsd || '';
        document.getElementById('cfg-rate-eur').value = result.rateEur || '';
        if (status) status.textContent = `Tasas BCV actualizadas: USD ${result.rateUsd} · EUR ${result.rateEur}`;
        adminToast('Tasas BCV actualizadas');
    } catch (error) {
        console.error('No se pudieron actualizar las tasas BCV:', error);
        if (status) status.textContent = error.message || 'No se pudieron actualizar las tasas';
        adminToast(error.message || 'No se pudieron actualizar las tasas', true);
    }
}

function switchAdminSection(section, trigger) {
    document.querySelectorAll('.admin-section').forEach(item => item.classList.remove('active'));
    document.getElementById(`section-${section}`)?.classList.add('active');
    document.querySelectorAll('.sidebar-nav li').forEach(item => item.classList.remove('active'));
    if (trigger) trigger.classList.add('active');
}

function setMobileTab(button) {
    button.parentElement.querySelectorAll('.dept-pill').forEach(item => item.classList.remove('active'));
    button.classList.add('active');
}

function clearAdminSession() {
    ADMIN_STATE.token = '';
    try {
        sessionStorage.removeItem(ADMIN_SESSION_KEY);
    } catch (error) {
        console.error('No se pudo limpiar la sesión Admin:', error);
    }
}

async function logout() {
    try {
        if (ADMIN_STATE.token) await adminRequest('adminLogout');
    } catch (error) {
        console.warn('La sesión ya no está activa en el servidor:', error);
    }
    clearAdminSession();
    showLogin();
}

async function shareCatalog() {
    const data = { title: CONFIG.storeName || 'Catálogo', url: window.location.origin };
    try {
        if (navigator.share) await navigator.share(data);
        else if (navigator.clipboard) {
            await navigator.clipboard.writeText(data.url);
            adminToast('Enlace del catálogo copiado');
        } else {
            window.prompt('Copia el enlace del catálogo:', data.url);
        }
    } catch (error) {
        if (error.name !== 'AbortError') {
            console.error('No se pudo compartir el catálogo:', error);
            adminToast('No se pudo compartir el catálogo', true);
        }
    }
}

function showQrModal(url) {
    const target = url || window.location.origin;
    const image = document.getElementById('qr-image');
    if (image) image.src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(target)}`;
    const button = document.getElementById('qr-copy-btn');
    if (button) button.onclick = () => navigator.clipboard.writeText(target)
        .then(() => adminToast('Enlace copiado'))
        .catch(error => {
            console.error('No se pudo copiar el enlace:', error);
            window.prompt('Copia el enlace:', target);
        });
    document.getElementById('qr-modal')?.classList.add('active');
}

function closeQrModal(event) {
    if (event && event.target !== document.getElementById('qr-modal')) return;
    document.getElementById('qr-modal')?.classList.remove('active');
}

function updatePWA() {
    window.location.reload();
}

function showUpdateBanner() {
    if (document.getElementById('pwa-update-banner')) return;
    const banner = document.createElement('div');
    banner.id = 'pwa-update-banner';
    banner.textContent = 'Hay una nueva versión disponible. Recarga para actualizar.';
    banner.style.cssText = 'position:fixed;top:16px;left:16px;right:16px;z-index:9999;background:#202020;color:white;padding:16px;border-radius:12px;';
    const button = document.createElement('button');
    button.textContent = 'Actualizar';
    button.onclick = updatePWA;
    banner.appendChild(button);
    document.body.appendChild(banner);
}

document.addEventListener('DOMContentLoaded', startAdmin);
