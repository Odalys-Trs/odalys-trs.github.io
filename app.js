const APP_STATE = {
    products: [],
    banners: [],
    cart: [],
    favorites: [],
    departments: [],
    categories: [],
    currentDept: 'Todos',
    currentCat: 'Todos',
    currentDrawerProduct: null,
    selectedVariants: { size: '', color: '' }
};

let heroInterval = null;
let heroCurrentSlide = 0;
let toastTimeout = null;
let installPrompt = null;

function initApp() {
    initTheme();
    registerServiceWorker();
    setupPwaInstallPrompt();
    loadCart();
    loadFavorites();
    setupStoreListeners();
    updateCartBadge();
    loadStoreData();
}

function setupPwaInstallPrompt() {
    const bar = document.getElementById('pwa-install-bar');
    const installButton = document.getElementById('pwa-install-button');
    const dismissButton = document.getElementById('pwa-install-dismiss');
    if (!bar || !installButton || !dismissButton) return;

    const dismissed = sessionStorage.getItem('pwa_install_dismissed') === 'true';
    if (dismissed) return;

    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const inStandaloneMode = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (ios && !inStandaloneMode) {
        bar.hidden = false;
        document.body.classList.add('pwa-install-visible');
        installButton.textContent = 'Cómo instalar';
        installButton.addEventListener('click', () => {
            showToast('En Safari, toca Compartir y luego “Añadir a pantalla de inicio”.');
        });
        dismissButton.addEventListener('click', () => {
            sessionStorage.setItem('pwa_install_dismissed', 'true');
            bar.hidden = true;
            document.body.classList.remove('pwa-install-visible');
        });
        return;
    }

    window.addEventListener('beforeinstallprompt', event => {
        event.preventDefault();
        installPrompt = event;
        bar.hidden = false;
        document.body.classList.add('pwa-install-visible');
    });

    installButton.addEventListener('click', async () => {
        if (!installPrompt) return;
        installPrompt.prompt();
        await installPrompt.userChoice;
        installPrompt = null;
        bar.hidden = true;
        document.body.classList.remove('pwa-install-visible');
    });

    dismissButton.addEventListener('click', () => {
        sessionStorage.setItem('pwa_install_dismissed', 'true');
        bar.hidden = true;
        document.body.classList.remove('pwa-install-visible');
    });

    window.addEventListener('appinstalled', () => {
        installPrompt = null;
        bar.hidden = true;
        document.body.classList.remove('pwa-install-visible');
    });
}

function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./sw.js').catch(error => {
        console.warn('No se pudo registrar el Service Worker:', error);
    });
}

function initTheme() {
    let theme = 'light';
    try {
        theme = localStorage.getItem('luxe_theme') === 'dark' ? 'dark' : 'light';
    } catch (error) {
        console.error('No se pudo leer el tema guardado:', error);
    }
    applyTheme(theme, false);
}

function applyTheme(theme, persist) {
    const dark = theme === 'dark';
    document.body.classList.toggle('dark-theme', dark);
    const button = document.getElementById('theme-toggle');
    if (button) {
        button.innerHTML = `<i class="ph ${dark ? 'ph-sun' : 'ph-moon'}"></i>`;
        button.title = dark ? 'Activar tema claro' : 'Activar tema oscuro';
        button.setAttribute('aria-label', button.title);
    }
    if (persist) {
        try {
            localStorage.setItem('luxe_theme', dark ? 'dark' : 'light');
        } catch (error) {
            console.error('No se pudo guardar el tema:', error);
            showToast('No se pudo guardar la preferencia de tema');
        }
    }
}

function toggleTheme() {
    applyTheme(document.body.classList.contains('dark-theme') ? 'light' : 'dark', true);
}

async function fetchStoreAction(action) {
    const url = new URL(API_BASE);
    url.searchParams.set('action', action);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${action}: HTTP ${response.status}`);
    const data = await response.json();
    if (!data || data.success !== true) {
        throw new Error(`${action}: ${data && data.error ? data.error : 'respuesta no válida'}`);
    }
    return data;
}

async function loadStoreData() {
    const actions = ['getProducts', 'getBanners', 'getConfig'];
    const results = await Promise.allSettled(actions.map(fetchStoreAction));
    const [productsResult, bannersResult, configResult] = results;

    if (productsResult.status === 'fulfilled' && Array.isArray(productsResult.value.products)) {
        APP_STATE.products = productsResult.value.products;
    } else {
        const error = productsResult.status === 'rejected'
            ? productsResult.reason
            : new Error('La respuesta de productos no contiene una lista');
        console.error('No se pudo cargar el catálogo:', error);
        showToast('No se pudo cargar el catálogo');
    }

    if (bannersResult.status === 'fulfilled' && Array.isArray(bannersResult.value.banners)) {
        APP_STATE.banners = bannersResult.value.banners;
    } else {
        const error = bannersResult.status === 'rejected'
            ? bannersResult.reason
            : new Error('La respuesta de banners no contiene una lista');
        console.error('No se pudieron cargar los banners:', error);
    }

    if (configResult.status === 'fulfilled') {
        applyStoreConfig(configResult.value);
    } else {
        console.error('No se pudo cargar la configuración de la tienda:', configResult.reason);
    }

    renderSectionTabs();
    renderProducts();
    renderFeaturedScroll();
    renderDeptShowcase();
    renderHeroSlider();
    checkDeepLink();
}

function applyStoreConfig(config) {
    if (config.storeName) {
        CONFIG.storeName = config.storeName;
        document.title = `${config.storeName} — todo para ti en un solo lugar`;
    }
    if (config.currency) CONFIG.currency = config.currency;
    if (Array.isArray(config.departments)) APP_STATE.departments = config.departments;
    if (Array.isArray(config.categories)) APP_STATE.categories = config.categories;
    if (config.whatsappNumber) CONFIG.whatsappNumber = String(config.whatsappNumber);
    if (config.themeColor) {
        CONFIG.themeColor = config.themeColor;
        document.documentElement.style.setProperty('--accent', config.themeColor);
        document.documentElement.style.setProperty('--accent-dark', config.themeColor);
    }
}

function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[char]);
}

function safeImageUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
        const url = new URL(value, window.location.href);
        return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
    } catch (_) {
        return '';
    }
}

function productImage(product) {
    const iconUrl = safeImageUrl(product.icon);
    if (iconUrl) return iconUrl;
    if (Array.isArray(product.images)) {
        const image = product.images.map(safeImageUrl).find(Boolean);
        if (image) return image;
    }
    return '';
}

function attachImageFallback(image) {
    image.addEventListener('error', () => {
        const placeholder = document.createElement('span');
        placeholder.className = 'image-fallback';
        placeholder.textContent = '📦';
        image.replaceWith(placeholder);
        const slide = placeholder.closest('.hero-slide');
        if (slide) {
            slide.classList.add('hero-slide-fallback');
            slide.querySelector('.hero-slide-gradient')?.remove();
        }
    }, { once: true });
}

function renderIcon(icon, altText, product) {
    const image = product ? productImage(product) : safeImageUrl(icon);
    if (image) {
        return `<img src="${escapeHtml(image)}" loading="lazy" alt="${escapeHtml(altText || 'Producto')}">`;
    }
    return escapeHtml(icon || '📦');
}

function formatPrice(value) {
    const amount = Number(value);
    return `${escapeHtml(CONFIG.currency || '$')}${(Number.isFinite(amount) ? amount : 0).toFixed(2)}`;
}

function uniqueProductValues(key) {
    const configured = key === 'department' ? APP_STATE.departments : APP_STATE.categories;
    const productValues = APP_STATE.products.map(product => String(product[key] || '').trim());
    return [...new Set([...configured, ...productValues].filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'es'));
}

function renderSectionTabs() {
    const departments = document.getElementById('public-depts');
    const categories = document.getElementById('public-cats');

    if (departments) {
        const values = ['Todos', ...uniqueProductValues('department')];
        departments.innerHTML = values.map(value => `
            <div class="dept-pill${value === APP_STATE.currentDept ? ' active' : ''}"
                data-dept="${escapeHtml(value)}" role="tab" aria-selected="${value === APP_STATE.currentDept}">
                <i class="ph ${value === 'Todos' ? 'ph-squares-four' : 'ph-storefront'}"></i>${escapeHtml(value)}
            </div>`).join('');
        departments.querySelectorAll('.dept-pill').forEach(pill => {
            pill.addEventListener('click', () => {
                APP_STATE.currentCat = 'Todos';
                APP_STATE.currentDept = pill.dataset.dept;
                renderSectionTabs();
                renderProducts();
            });
        });
    }

    if (categories) {
        const values = ['Todos', ...uniqueProductValues('category')];
        categories.innerHTML = values.map(value => `
            <div class="cat-card${value === APP_STATE.currentCat ? ' active' : ''}"
                data-cat="${escapeHtml(value)}" role="button" tabindex="0">
                <i class="ph ${value === 'Todos' ? 'ph-sparkle' : 'ph-tag'}"></i>
                <span>${escapeHtml(value === 'Todos' ? 'Novedades' : value)}</span>
            </div>`).join('');
        categories.querySelectorAll('.cat-card').forEach(card => {
            const select = () => {
                APP_STATE.currentCat = card.dataset.cat;
                renderSectionTabs();
                renderProducts();
            };
            card.addEventListener('click', select);
            card.addEventListener('keydown', event => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    select();
                }
            });
        });
    }
}

function getVisibleProducts() {
    return APP_STATE.products.filter(product => {
        const matchesDepartment = APP_STATE.currentDept === 'Todos' ||
            product.department === APP_STATE.currentDept ||
            product.department === 'Unisex';
        const matchesCategory = APP_STATE.currentCat === 'Todos' ||
            product.category === APP_STATE.currentCat;
        return matchesDepartment && matchesCategory;
    });
}

function createProductCard(product, index, featured) {
    const card = document.createElement('article');
    card.className = featured ? 'featured-card' : `product-item reveal visible stagger-${(index % 6) + 1}`;
    card.tabIndex = 0;
    card.setAttribute('role', 'listitem');
    const soldOut = product.stock !== undefined && Number(product.stock) <= 0;
    const title = escapeHtml(product.name || 'Producto sin nombre');
    const category = escapeHtml(product.category || 'Sin categoría');
    const image = productImage(product);
    const favorite = APP_STATE.favorites.includes(String(product.id));

    card.innerHTML = `
        <button class="fav-btn${favorite ? ' heart-active' : ''}" type="button" aria-label="${favorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}">
            <i class="ph${favorite ? '-fill' : ''} ph-heart"></i>
        </button>
        <div class="product-img-box" style="position:relative;">
            ${image
                ? `<img src="${escapeHtml(image)}" loading="lazy" alt="${title}">`
                : `<span style="font-size:${featured ? '64px' : '44px'};">${renderIcon(product.icon)}</span>`}
            ${soldOut ? '<span class="stock-label">AGOTADO</span>' : ''}
        </div>
        <div class="${featured ? 'featured-info' : ''}">
            <span class="product-tag">${category}</span>
            <div class="product-title">${title}</div>
            <div class="product-bottom">
                <div class="price">${formatPrice(product.price)}</div>
                <button class="add-cart-btn btn-block" type="button" ${soldOut ? 'disabled' : ''}>
                    <i class="ph ph-plus"></i> Añadir
                </button>
            </div>
        </div>`;

    card.addEventListener('click', event => {
        if (!event.target.closest('button')) openDrawer(product);
    });
    const cardImage = card.querySelector('.product-img-box img');
    if (cardImage) attachImageFallback(cardImage);
    card.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.target.closest('button')) openDrawer(product);
    });
    card.querySelector('.fav-btn').addEventListener('click', event => toggleFav(event.currentTarget, event, product.id));
    card.querySelector('.add-cart-btn').addEventListener('click', event => {
        if (soldOut) return;
        const hasVariants = (Array.isArray(product.sizes) && product.sizes.length > 0) ||
            (Array.isArray(product.colors) && product.colors.length > 0);
        if (hasVariants) openDrawer(product);
        else addToCart(product.id, event);
    });
    return card;
}

function renderProducts() {
    const container = document.getElementById('products-container');
    if (!container) return;
    container.replaceChildren();
    const products = getVisibleProducts();
    const count = document.getElementById('product-count');
    if (count) count.textContent = `${products.length} producto${products.length === 1 ? '' : 's'}`;

    if (!products.length) {
        container.innerHTML = `
            <div style="grid-column:1/-1; text-align:center; padding:50px 20px; color:var(--text-light);">
                <i class="ph ph-package" style="font-size:56px; margin-bottom:12px; opacity:.35; display:block;"></i>
                <h3 style="font-size:16px; color:var(--text-secondary); margin-bottom:6px;">Sin productos</h3>
                <p style="font-size:13px;">Pronto añadiremos novedades a esta sección.</p>
            </div>`;
        return;
    }
    products.forEach((product, index) => container.appendChild(createProductCard(product, index, false)));
}

function renderFeaturedScroll() {
    const section = document.getElementById('featured-section');
    const container = document.getElementById('featured-scroll');
    if (!section || !container) return;
    const featured = APP_STATE.products.filter(product => product.featured === true || product.featured === 'Sí');
    const newest = [...APP_STATE.products].sort((a, b) => Number(b.id) - Number(a.id));
    const products = (featured.length ? featured : newest).slice(0, 8);
    section.style.display = products.length ? '' : 'none';
    container.replaceChildren();
    products.forEach((product, index) => container.appendChild(createProductCard(product, index, true)));
}

function renderDeptShowcase() {
    const container = document.getElementById('dept-showcase-container');
    if (!container) return;
    container.replaceChildren();
    uniqueProductValues('department').forEach(department => {
        const products = APP_STATE.products
            .filter(product => product.department === department)
            .sort((a, b) => Number(b.id) - Number(a.id))
            .slice(0, 6);
        if (!products.length) return;
        const section = document.createElement('section');
        section.className = 'dept-showcase';
        section.innerHTML = `
            <div class="section-title">${escapeHtml(department)}<i class="ph ph-caret-right" style="font-size:16px;"></i></div>
            <div class="dept-showcase-scroll"></div>`;
        const scroll = section.querySelector('.dept-showcase-scroll');
        products.forEach((product, index) => scroll.appendChild(createProductCard(product, index, true)));
        container.appendChild(section);
    });
}

function renderHeroSlider() {
    const slider = document.getElementById('hero-slider');
    const dotsContainer = document.getElementById('hero-dots');
    if (!slider || !dotsContainer) return;
    slider.querySelectorAll('.hero-slide').forEach(slide => slide.remove());
    dotsContainer.replaceChildren();
    clearInterval(heroInterval);

    const banners = APP_STATE.banners.filter(banner => banner.active === true || banner.active === 'Sí');
    const slides = banners.length ? banners : [{
        title: 'Todo para ti en un solo lugar',
        subtitle: CONFIG.storeName || 'Catálogo',
        btnText: 'Explora el catálogo',
        imageUrl: ''
    }];

    slides.forEach((banner, index) => {
        const slide = document.createElement('div');
        const image = safeImageUrl(banner.imageUrl);
        slide.className = `hero-slide${image ? '' : ' hero-slide-fallback'}${index === 0 ? ' active' : ''}`;
        if (image) {
            const img = document.createElement('img');
            img.className = 'hero-slide-bg';
            img.src = image;
            img.alt = banner.title || 'Promoción';
            img.loading = 'lazy';
            attachImageFallback(img);
            slide.appendChild(img);
            const gradient = document.createElement('div');
            gradient.className = 'hero-slide-gradient';
            slide.appendChild(gradient);
        }
        const content = document.createElement('div');
        content.className = 'hero-slide-content';
        content.innerHTML = `
            ${banner.subtitle ? `<span class="slide-badge">${escapeHtml(banner.subtitle)}</span>` : ''}
            <h2>${escapeHtml(banner.title || 'Descubre nuestro catálogo')}</h2>
            <p>${escapeHtml(banner.btnText || 'Ver catálogo')}</p>`;
        slide.appendChild(content);
        slide.addEventListener('click', () => {
            document.getElementById('products-container')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        slider.insertBefore(slide, slider.querySelector('.hero-arrow'));

        if (slides.length > 1) {
            const dot = document.createElement('button');
            dot.className = `hero-dot${index === 0 ? ' active' : ''}`;
            dot.type = 'button';
            dot.setAttribute('aria-label', `Ver banner ${index + 1}`);
            dot.addEventListener('click', () => goToSlide(index));
            dotsContainer.appendChild(dot);
        }
    });

    heroCurrentSlide = 0;
    if (slides.length > 1) heroInterval = setInterval(() => heroSlide(1), 5000);
    setupSwipe(slider);
}

function goToSlide(index) {
    const slides = [...document.querySelectorAll('#hero-slider .hero-slide')];
    const dots = [...document.querySelectorAll('#hero-dots .hero-dot')];
    if (!slides.length) return;
    heroCurrentSlide = (index + slides.length) % slides.length;
    slides.forEach((slide, i) => slide.classList.toggle('active', i === heroCurrentSlide));
    dots.forEach((dot, i) => dot.classList.toggle('active', i === heroCurrentSlide));
}

function heroSlide(direction) {
    goToSlide(heroCurrentSlide + direction);
}

function setupSwipe(element) {
    if (element.dataset.swipeReady) return;
    element.dataset.swipeReady = 'true';
    let startX = 0;
    element.addEventListener('touchstart', event => { startX = event.changedTouches[0].screenX; }, { passive: true });
    element.addEventListener('touchend', event => {
        const difference = event.changedTouches[0].screenX - startX;
        if (Math.abs(difference) > 45) heroSlide(difference < 0 ? 1 : -1);
    }, { passive: true });
}

function searchProducts(query) {
    const results = document.getElementById('search-results');
    if (!results) return;
    const value = String(query || '').trim().toLocaleLowerCase('es');
    results.replaceChildren();
    if (!value) {
        results.style.display = 'none';
        return;
    }

    const matches = APP_STATE.products.filter(product =>
        [product.name, product.category, product.department]
            .some(field => String(field || '').toLocaleLowerCase('es').includes(value))
    ).slice(0, 20);
    results.style.display = 'block';

    if (!matches.length) {
        results.innerHTML = '<div style="text-align:center;padding:28px;color:var(--text-light)">Sin resultados</div>';
        return;
    }
    matches.forEach(product => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'search-result-card';
        const image = productImage(product);
        row.innerHTML = `
            <span class="search-result-thumb">${image
                ? `<img src="${escapeHtml(image)}" alt="">`
                : escapeHtml(product.icon || '📦')}</span>
            <span class="search-result-details">
                <strong>${escapeHtml(product.name || 'Producto')}</strong>
                <span>${escapeHtml(product.category || '')} · ${formatPrice(product.price)}</span>
            </span>`;
        const thumbnail = row.querySelector('.search-result-thumb img');
        if (thumbnail) attachImageFallback(thumbnail);
        row.addEventListener('click', () => {
            results.style.display = 'none';
            document.getElementById('search-input').value = '';
            openDrawer(product);
        });
        results.appendChild(row);
    });
}

function toggleSearch() {
    const input = document.getElementById('search-input');
    const results = document.getElementById('search-results');
    if (!input) return;
    input.focus();
    input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (input.value.trim()) searchProducts(input.value);
    else if (results) results.style.display = 'none';
}

function scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openWhatsAppSupport() {
    const number = String(CONFIG.whatsappNumber || '').replace(/\D/g, '');
    if (!number) {
        showToast('No hay un número de WhatsApp configurado');
        return;
    }
    const message = encodeURIComponent(`Hola, quisiera información sobre ${CONFIG.storeName || 'la tienda'}.`);
    window.open(`https://wa.me/${number}?text=${message}`, '_blank', 'noopener');
}

function loadCart() {
    try {
        const saved = JSON.parse(localStorage.getItem('luxe_cart') || '[]');
        APP_STATE.cart = Array.isArray(saved) ? saved.filter(item =>
            item && item.id !== undefined && Number(item.qty) > 0
        ) : [];
    } catch (error) {
        console.error('No se pudo recuperar el carrito guardado:', error);
        APP_STATE.cart = [];
    }
}

function loadFavorites() {
    try {
        const saved = JSON.parse(localStorage.getItem('luxe_favorites') || '[]');
        APP_STATE.favorites = Array.isArray(saved) ? saved.map(String) : [];
    } catch (error) {
        console.error('No se pudieron recuperar los favoritos guardados:', error);
        APP_STATE.favorites = [];
    }
}

function saveCart() {
    try {
        localStorage.setItem('luxe_cart', JSON.stringify(APP_STATE.cart));
    } catch (error) {
        console.error('No se pudo guardar el carrito:', error);
        showToast('No se pudo guardar el carrito en este dispositivo');
    }
}

function updateCartBadge() {
    const badge = document.getElementById('cart-badge');
    if (!badge) return;
    const count = APP_STATE.cart.reduce((sum, item) => sum + Number(item.qty || 0), 0);
    badge.textContent = String(count);
    badge.style.display = count > 0 ? 'flex' : 'none';
}

function cartTotal() {
    return APP_STATE.cart.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.qty || 0), 0);
}

function addToCart(id, event, variants) {
    if (event) event.stopPropagation();
    const product = APP_STATE.products.find(item => String(item.id) === String(id));
    if (!product) {
        showToast('Producto no encontrado');
        return;
    }
    if (product.stock !== undefined && Number(product.stock) <= 0) {
        showToast('Este producto está agotado');
        return;
    }

    const selected = variants || {};
    const variantKey = `${selected.size || ''}|${selected.color || ''}`;
    const existing = APP_STATE.cart.find(item =>
        String(item.id) === String(id) && (item.variantKey || '|') === variantKey
    );
    const stock = Number(product.stock);
    if (existing && Number.isFinite(stock) && existing.qty >= stock) {
        showToast('No hay más unidades disponibles');
        return;
    }

    if (existing) existing.qty += 1;
    else APP_STATE.cart.push({
        id: product.id,
        name: product.name || 'Producto',
        price: Number(product.price) || 0,
        icon: product.icon || '📦',
        image: productImage(product),
        qty: 1,
        size: selected.size || '',
        color: selected.color || '',
        variantKey
    });

    saveCart();
    updateCartBadge();
    renderCartItems();
    showToast(`${product.name || 'Producto'} añadido a la bolsa`);
    const bagIcon = document.querySelector('.header-actions .ph-handbag');
    if (bagIcon) {
        bagIcon.parentElement.classList.add('cart-bounce');
        setTimeout(() => bagIcon.parentElement.classList.remove('cart-bounce'), 500);
    }
}

function renderCartItems() {
    const list = document.getElementById('cart-items-list');
    const footer = document.getElementById('cart-footer');
    const empty = document.getElementById('cart-empty');
    const total = document.getElementById('cart-total');
    if (!list) return;
    list.replaceChildren();
    const hasItems = APP_STATE.cart.length > 0;
    if (empty) empty.style.display = hasItems ? 'none' : 'flex';
    if (footer) footer.style.display = hasItems ? 'block' : 'none';
    if (total) total.textContent = formatPrice(cartTotal());

    APP_STATE.cart.forEach(item => {
        const row = document.createElement('div');
        row.className = 'cart-item';
        const image = safeImageUrl(item.image || item.icon);
        row.innerHTML = `
            <div class="cart-item-icon">${image
                ? `<img src="${escapeHtml(image)}" alt="" loading="lazy">`
                : escapeHtml(item.icon || '📦')}</div>
            <div class="cart-item-details">
                <h4>${escapeHtml(item.name || 'Producto')}</h4>
                <span>${formatPrice(item.price)} c/u${item.size || item.color
                    ? ` · ${escapeHtml([item.size, item.color].filter(Boolean).join(' / '))}` : ''}</span>
            </div>
            <div class="cart-item-qty">
                <button class="qty-btn" type="button" aria-label="Quitar una unidad">−</button>
                <span class="qty-val">${Number(item.qty) || 1}</span>
                <button class="qty-btn" type="button" aria-label="Añadir una unidad">+</button>
            </div>`;
        const cartImage = row.querySelector('.cart-item-icon img');
        if (cartImage) attachImageFallback(cartImage);
        const buttons = row.querySelectorAll('.qty-btn');
        buttons[0].addEventListener('click', () => updateQty(item.id, -1, item.variantKey));
        buttons[1].addEventListener('click', () => updateQty(item.id, 1, item.variantKey));
        list.appendChild(row);
    });
}

function updateQty(id, delta, variantKey) {
    const item = APP_STATE.cart.find(entry =>
        String(entry.id) === String(id) && (entry.variantKey || '|') === (variantKey || '|')
    );
    if (!item) return;
    if (delta > 0) {
        const product = APP_STATE.products.find(entry => String(entry.id) === String(id));
        const stock = Number(product && product.stock);
        if (Number.isFinite(stock) && item.qty >= stock) {
            showToast('No hay más unidades disponibles');
            return;
        }
    }
    item.qty += delta;
    if (item.qty <= 0) APP_STATE.cart = APP_STATE.cart.filter(entry => entry !== item);
    saveCart();
    updateCartBadge();
    renderCartItems();
}

function openCart() {
    renderCartItems();
    document.getElementById('cart-drawer')?.classList.add('active');
    document.getElementById('cart-backdrop')?.classList.add('active');
    document.body.style.overflow = 'hidden';
}

function closeCart() {
    document.getElementById('cart-drawer')?.classList.remove('active');
    document.getElementById('cart-backdrop')?.classList.remove('active');
    if (!document.querySelector('.drawer-overlay.active, .search-overlay.active')) {
        document.body.style.overflow = '';
    }
}

function openDrawerById(id, event) {
    if (event) event.stopPropagation();
    const product = APP_STATE.products.find(item => String(item.id) === String(id));
    if (product) openDrawer(product);
}

function openDrawer(product) {
    if (!product) return;
    APP_STATE.currentDrawerProduct = product;
    APP_STATE.selectedVariants = { size: '', color: '' };
    const drawer = document.getElementById('product-detail-drawer');
    const imageContainer = document.getElementById('drawer-img');
    if (!drawer || !imageContainer) return;

    imageContainer.innerHTML = renderIcon(product.icon, product.name, product);
    const drawerImage = imageContainer.querySelector('img');
    if (drawerImage) attachImageFallback(drawerImage);
    const title = document.getElementById('drawer-title');
    const price = document.getElementById('drawer-price');
    const variants = document.getElementById('drawer-variants');
    const sizes = document.getElementById('drawer-sizes');
    const colors = document.getElementById('drawer-colors');
    if (title) title.textContent = product.name || 'Producto';
    if (price) price.textContent = formatPrice(product.price);
    if (variants) variants.style.display = 'none';

    if (Array.isArray(product.sizes) && product.sizes.length) {
        if (variants) variants.style.display = 'block';
        if (sizes) sizes.innerHTML = `<p>Talla:</p><div class="drawer-pills-row">${product.sizes.map(value =>
            `<button type="button" class="select-pill" data-variant="size" data-value="${escapeHtml(value)}">${escapeHtml(value)}</button>`
        ).join('')}</div>`;
    } else if (sizes) sizes.replaceChildren();
    if (Array.isArray(product.colors) && product.colors.length) {
        if (variants) variants.style.display = 'block';
        if (colors) colors.innerHTML = `<p>Color:</p><div class="drawer-pills-row">${product.colors.map(value =>
            `<button type="button" class="select-pill" data-variant="color" data-value="${escapeHtml(value)}">${escapeHtml(value)}</button>`
        ).join('')}</div>`;
    } else if (colors) colors.replaceChildren();

    drawer.querySelectorAll('.select-pill[data-variant]').forEach(pill => {
        pill.addEventListener('click', () => selectVariant(pill.dataset.variant, pill.dataset.value, pill));
    });
    const addButton = document.getElementById('drawer-add-btn');
    const soldOut = product.stock !== undefined && Number(product.stock) <= 0;
    if (addButton) {
        addButton.disabled = soldOut;
        addButton.innerHTML = soldOut
            ? '<i class="ph ph-prohibit"></i> AGOTADO'
            : '<i class="ph ph-shopping-bag"></i> Añadir a la Bolsa';
        addButton.onclick = () => {
            if (soldOut) return;
            if (product.sizes && product.sizes.length && !APP_STATE.selectedVariants.size) {
                showToast('Selecciona una talla');
                return;
            }
            if (product.colors && product.colors.length && !APP_STATE.selectedVariants.color) {
                showToast('Selecciona un color');
                return;
            }
            addToCart(product.id, null, APP_STATE.selectedVariants);
            closeDrawer();
        };
    }
    drawer.classList.add('active');
    document.body.style.overflow = 'hidden';
    const url = new URL(window.location.href);
    url.searchParams.set('product', product.id);
    history.replaceState(null, '', url);
}

function selectVariant(type, value, element) {
    APP_STATE.selectedVariants[type] = value;
    element.parentElement.querySelectorAll('.select-pill').forEach(pill => pill.classList.remove('active'));
    element.classList.add('active');
}

function closeDrawer(event) {
    if (event && event.target !== document.getElementById('product-detail-drawer')) return;
    document.getElementById('product-detail-drawer')?.classList.remove('active');
    const url = new URL(window.location.href);
    url.searchParams.delete('product');
    history.replaceState(null, '', url);
    if (!document.querySelector('.cart-drawer.active, .search-overlay.active')) {
        document.body.style.overflow = '';
    }
}

function openCheckoutForm() {
    if (!APP_STATE.cart.length) {
        showToast('Tu bolsa está vacía');
        return;
    }
    closeCart();
    document.getElementById('checkout-overlay')?.classList.add('active');
    document.body.style.overflow = 'hidden';
    calculateLayawayInitial();
}

function closeCheckoutForm() {
    document.getElementById('checkout-overlay')?.classList.remove('active');
    document.body.style.overflow = '';
}

function toggleLayawayOptions() {
    const isLayaway = document.querySelector('input[name="chk-pay-type"]:checked')?.value === 'layaway';
    const options = document.getElementById('layaway-options');
    if (options) options.style.display = isLayaway ? 'block' : 'none';
    calculateLayawayInitial();
}

function calculateLayawayInitial() {
    const installments = Math.max(1, Number(document.getElementById('chk-installments')?.value) || 2);
    const initial = Math.ceil((cartTotal() / installments) * 100) / 100;
    const label = document.getElementById('chk-layaway-initial');
    if (label) label.textContent = formatPrice(initial);
    return initial;
}

async function handleCheckoutSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!APP_STATE.cart.length) {
        showToast('Tu bolsa está vacía');
        return;
    }
    const customer = {
        name: document.getElementById('chk-name').value.trim(),
        id: document.getElementById('chk-id').value.trim(),
        phone: document.getElementById('chk-phone').value.trim(),
        address: document.getElementById('chk-address').value.trim()
    };
    const isLayaway = document.querySelector('input[name="chk-pay-type"]:checked')?.value === 'layaway';
    const total = cartTotal();
    const initial = isLayaway ? calculateLayawayInitial() : total;
    const reference = document.getElementById('chk-reference')?.value.trim() || '';
    const installments = Number(document.getElementById('chk-installments')?.value) || 1;
    const details = APP_STATE.cart.map(item => {
        const variant = [item.size, item.color].filter(Boolean).join(' / ');
        return `${item.qty}x ${item.name}${variant ? ` (${variant})` : ''}`;
    }).join(', ');
    const shipping = `Entrega: ${customer.name}; documento: ${customer.id}; teléfono: ${customer.phone}; dirección: ${customer.address}`;
    const order = {
        action: 'saveOrder',
        client: customer.name,
        customer: {
            name: customer.name,
            id: customer.id,
            phone: customer.phone,
            address: customer.address
        },
        amount: total,
        detail: `${details}. ${shipping}`,
        date: new Date().toLocaleDateString('es-VE'),
        status: isLayaway ? 'active' : 'pending',
        orderType: isLayaway ? 'apartado' : 'completo',
        remainingAmount: Math.max(0, Number((total - initial).toFixed(2))),
        payments: isLayaway ? [{ amount: initial, reference, installments, date: new Date().toISOString() }] : []
    };
    const submit = form.querySelector('[type="submit"]');
    if (submit) {
        submit.disabled = true;
        submit.dataset.originalText = submit.textContent;
        submit.textContent = 'Enviando pedido…';
    }

    try {
        const response = await fetch(API_BASE, { method: 'POST', body: JSON.stringify(order) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = await response.json();
        if (!result || result.success !== true) {
            throw new Error(result && result.error ? result.error : 'El servidor rechazó el pedido');
        }

        const number = String(CONFIG.whatsappNumber || '').replace(/\D/g, '');
        const messageLines = [
            `*🛍️ Nuevo pedido — ${CONFIG.storeName || 'Tienda'}*`,
            '',
            ...APP_STATE.cart.map((item, index) => {
                const variant = [item.size, item.color].filter(Boolean).join(' / ');
                return `${index + 1}. *${item.name}*${variant ? ` (${variant})` : ''} — ${item.qty} x ${formatPrice(item.price)} = ${formatPrice(item.price * item.qty)}`;
            }),
            '',
            `*Total: ${formatPrice(total)}*`,
            isLayaway ? `Apartado: inicial ${formatPrice(initial)} de ${installments} cuotas; saldo ${formatPrice(total - initial)}.` : 'Pago completo.',
            reference ? `Referencia de pago inicial: ${reference}` : '',
            '',
            '*Datos de entrega*',
            `Nombre: ${customer.name}`,
            `Documento: ${customer.id}`,
            `Teléfono: ${customer.phone}`,
            `Dirección: ${customer.address}`,
            `N.º de pedido: ${result.id || 'registrado'}`
        ].filter(Boolean);
        const whatsappUrl = `https://wa.me/${number}?text=${encodeURIComponent(messageLines.join('\n'))}`;
        APP_STATE.cart = [];
        saveCart();
        updateCartBadge();
        renderCartItems();
        closeCheckoutForm();
        form.reset();
        window.location.href = whatsappUrl;
    } catch (error) {
        console.error('No se pudo procesar el pedido:', error);
        showToast('No se pudo registrar el pedido. Intenta de nuevo.');
    } finally {
        if (submit) {
            submit.disabled = false;
            submit.textContent = submit.dataset.originalText || 'Confirmar y Enviar Pedido';
        }
    }
}

function toggleFav(button, event, id) {
    if (event) event.stopPropagation();
    const productId = String(id || button.closest('.product-item, .featured-card')?.dataset.productId || '');
    if (!productId) return;
    const index = APP_STATE.favorites.indexOf(productId);
    if (index >= 0) APP_STATE.favorites.splice(index, 1);
    else APP_STATE.favorites.push(productId);
    try {
        localStorage.setItem('luxe_favorites', JSON.stringify(APP_STATE.favorites));
    } catch (error) {
        console.error('No se pudieron guardar los favoritos:', error);
    }
    renderProducts();
    renderFeaturedScroll();
    showToast(index >= 0 ? 'Quitado de favoritos' : 'Añadido a favoritos');
}

function shareProduct() {
    const product = APP_STATE.currentDrawerProduct;
    if (!product) return;
    const url = new URL(window.location.href);
    url.searchParams.set('product', product.id);
    const shareData = { title: product.name, text: `${product.name} — ${formatPrice(product.price)}`, url: url.href };
    if (navigator.share) {
        navigator.share(shareData).catch(error => {
            if (error.name !== 'AbortError') console.error('No se pudo compartir el producto:', error);
        });
        return;
    }
    navigator.clipboard?.writeText(url.href)
        .then(() => showToast('Enlace copiado'))
        .catch(() => window.prompt('Copia el enlace del producto:', url.href));
}

function showQrModal(url) {
    const target = url || window.location.href;
    const image = document.getElementById('qr-image');
    const modal = document.getElementById('qr-modal');
    const copy = document.getElementById('qr-copy-btn');
    if (image) image.src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(target)}`;
    if (copy) copy.onclick = async () => {
        try {
            await navigator.clipboard.writeText(target);
            showToast('Enlace copiado');
        } catch (error) {
            console.error('No se pudo copiar el enlace:', error);
            window.prompt('Copia el enlace:', target);
        }
    };
    modal?.classList.add('active');
}

function closeQrModal(event) {
    if (event && event.target !== document.getElementById('qr-modal')) return;
    document.getElementById('qr-modal')?.classList.remove('active');
    if (!document.querySelector('.drawer-overlay.active, .cart-drawer.active, .search-overlay.active')) {
        document.body.style.overflow = '';
    }
}

function checkDeepLink() {
    const id = new URLSearchParams(window.location.search).get('product');
    if (!id) return;
    const product = APP_STATE.products.find(item => String(item.id) === id);
    if (product) openDrawer(product);
}

function showToast(message) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => toast.classList.remove('show'), 2400);
}

function setupStoreListeners() {
    document.getElementById('checkout-form')?.addEventListener('submit', handleCheckoutSubmit);
    document.getElementById('checkout-overlay')?.addEventListener('click', event => {
        if (event.target.id === 'checkout-overlay') closeCheckoutForm();
    });
    document.addEventListener('click', event => {
        const results = document.getElementById('search-results');
        if (results && !event.target.closest('.header-search') && !event.target.closest('#search-results')) {
            results.style.display = 'none';
        }
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            closeCheckoutForm();
            closeCart();
            closeDrawer();
            closeQrModal();
            const results = document.getElementById('search-results');
            if (results) results.style.display = 'none';
        }
    });
    document.querySelectorAll('.nav-link').forEach(link => {
        link.addEventListener('click', () => {
            document.querySelectorAll('.nav-link').forEach(item => item.classList.remove('active'));
            link.classList.add('active');
        });
    });
}

document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('products-container')) initApp();
});
