/* Логика приложения Finance Tracker */
const App = (() => {
  // Ключи localStorage
  const STORAGE_KEYS = {
    TRANSACTIONS: 'ft_transactions',
    CATEGORIES: 'ft_categories',
    THEME: 'ft_theme',
    PERIOD: 'ft_period'
  };

  // Категории по умолчанию
  const DEFAULT_CATEGORIES = {
    income: ['Зарплата', 'Подработка', 'Премия', 'Подарки', 'Инвестиции', 'Прочее'],
    expense: [
      'Подписки',
      'Коммуналка',
      'Продукты',
      'Аренда',
      'Транспорт',
      'Здоровье',
      'Развлечения',
      'Одежда',
      'Прочее'
    ]
  };

  // Палитра цветов для круговой диаграммы
  const CHART_COLORS = [
    '#3b82f6',
    '#10b981',
    '#f59e0b',
    '#ef4444',
    '#8b5cf6',
    '#ec4899',
    '#06b6d4',
    '#84cc16',
    '#f97316',
    '#6366f1'
  ];

  // Состояние приложения (единый источник истины)
  const state = {
    transactions: [],
    categories: {
      income: [...DEFAULT_CATEGORIES.income],
      expense: [...DEFAULT_CATEGORIES.expense]
    },
    filters: {
      type: 'all',
      category: 'all',
      sort: 'date-desc',
      search: '',
      period: 'month'
    },
    theme: 'light',
    editMode: null
  };

  // Вспомогательные переменные UI
  let lastAddedId = null;
  let activeModalId = null;
  let lastFocusedElement = null;
  let confirmResolver = null;
  let renamingCategory = null; // { type, name }

  // Ссылки на DOM-элементы
  const dom = {};

  function cacheDom() {
    dom.themeToggle = document.getElementById('theme-toggle');
    dom.themeChoiceBtns = document.querySelectorAll('.theme-choice-btn[data-theme-choice]');
    dom.settingsBtn = document.getElementById('settings-btn');
    dom.summaryPeriodFilter = document.getElementById('summary-period-filter');
    dom.balanceValue = document.getElementById('balance-value');
    dom.incomeValue = document.getElementById('income-value');
    dom.expenseValue = document.getElementById('expense-value');

    dom.formHeading = document.getElementById('form-heading');
    dom.txForm = document.getElementById('tx-form');
    dom.txEditId = document.getElementById('tx-edit-id');
    dom.txTypeRadios = document.querySelectorAll('input[name="tx-type"]');
    dom.txAmount = document.getElementById('tx-amount');
    dom.txAmountError = document.getElementById('tx-amount-error');
    dom.txCategory = document.getElementById('tx-category');
    dom.txCategoryError = document.getElementById('tx-category-error');
    dom.txDate = document.getElementById('tx-date');
    dom.txDateWarning = document.getElementById('tx-date-warning');
    dom.txDateError = document.getElementById('tx-date-error');
    dom.txComment = document.getElementById('tx-comment');
    dom.txSubmit = document.getElementById('tx-submit');
    dom.txCancelEdit = document.getElementById('tx-cancel-edit');

    dom.periodFilter = document.getElementById('period-filter');
    dom.expenseChart = document.getElementById('expense-chart');
    dom.topCategories = document.getElementById('top-categories');

    dom.filterType = document.getElementById('filter-type');
    dom.filterCategory = document.getElementById('filter-category');
    dom.sortBy = document.getElementById('sort-by');
    dom.searchInput = document.getElementById('search-input');
    dom.txList = document.getElementById('tx-list');

    dom.settingsModal = document.getElementById('settings-modal');
    dom.addExpenseCatForm = document.getElementById('add-expense-cat-form');
    dom.newExpenseCat = document.getElementById('new-expense-cat');
    dom.expenseCatList = document.getElementById('expense-cat-list');
    dom.addIncomeCatForm = document.getElementById('add-income-cat-form');
    dom.newIncomeCat = document.getElementById('new-income-cat');
    dom.incomeCatList = document.getElementById('income-cat-list');
    dom.exportBtn = document.getElementById('export-btn');
    dom.importBtn = document.getElementById('import-btn');
    dom.importFile = document.getElementById('import-file');
    dom.resetBtn = document.getElementById('reset-btn');

    dom.confirmModal = document.getElementById('confirm-modal');
    dom.confirmTitle = document.getElementById('confirm-title');
    dom.confirmMessage = document.getElementById('confirm-message');
    dom.confirmOk = document.getElementById('confirm-ok');
    dom.confirmCancel = document.getElementById('confirm-cancel');

    dom.toastContainer = document.getElementById('toast-container');
  }

  /* ================= Период аналитики и сводки ================= */

  function loadPeriod() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.PERIOD);
      if (['week', 'month', 'year', 'all'].includes(saved)) {
        state.filters.period = saved;
      }
    } catch {
      state.filters.period = 'month';
    }
  }

  function setPeriodFilter(period) {
    state.filters.period = period;
    safeSetItem(STORAGE_KEYS.PERIOD, period);
    if (dom.periodFilter) dom.periodFilter.value = period;
    if (dom.summaryPeriodFilter) dom.summaryPeriodFilter.value = period;
    renderSummary();
    renderChart();
    renderTopCategories();
  }

  /* ================= Утилиты ================= */

  function generateId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function escapeHtml(str) {
    if (typeof str !== 'string') return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const currencyFormatter = new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB'
  });

  function formatCurrency(amount) {
    return currencyFormatter.format(amount);
  }

  function formatDate(isoString) {
    if (!isoString || typeof isoString !== 'string') return '';
    const parts = isoString.split('-');
    if (parts.length !== 3) return isoString;
    const [year, month, day] = parts;
    return `${day}.${month}.${year}`;
  }

  function getTodayIso() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function showToast(message, variant = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast${variant !== 'info' ? ` toast--${variant}` : ''}`;
    toast.textContent = message;
    dom.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.remove();
    }, 3500);
  }

  /* ================= Хранилище (localStorage) ================= */

  function safeSetItem(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (err) {
      console.error('Ошибка записи в localStorage:', err);
      showToast('Не удалось сохранить данные. Проверьте настройки браузера.', 'error');
      return false;
    }
  }

  function saveTransactions() {
    return safeSetItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(state.transactions));
  }

  function loadTransactions() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.TRANSACTIONS);
      if (!raw) {
        state.transactions = [];
        return;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        throw new Error('Некорректный формат массива транзакций');
      }
      state.transactions = parsed.filter(isValidTransactionObject);
    } catch (err) {
      console.warn('Ошибка чтения транзакций из localStorage, сброс к пустому списку:', err);
      state.transactions = [];
      showToast('Повреждённые данные транзакций сброшены к значениям по умолчанию.', 'error');
    }
  }

  function saveCategories() {
    return safeSetItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(state.categories));
  }

  function loadCategories() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CATEGORIES);
      if (!raw) {
        state.categories = {
          income: [...DEFAULT_CATEGORIES.income],
          expense: [...DEFAULT_CATEGORIES.expense]
        };
        saveCategories();
        return;
      }
      const parsed = JSON.parse(raw);
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !Array.isArray(parsed.income) ||
        !Array.isArray(parsed.expense)
      ) {
        throw new Error('Некорректный формат категорий');
      }
      state.categories = {
        income: parsed.income.filter((c) => typeof c === 'string' && c.trim() !== ''),
        expense: parsed.expense.filter((c) => typeof c === 'string' && c.trim() !== '')
      };
    } catch (err) {
      console.warn('Ошибка чтения категорий из localStorage, сброс к значениям по умолчанию:', err);
      state.categories = {
        income: [...DEFAULT_CATEGORIES.income],
        expense: [...DEFAULT_CATEGORIES.expense]
      };
      showToast('Повреждённые категории сброшены к значениям по умолчанию.', 'error');
    }
  }

  function saveTheme() {
    return safeSetItem(STORAGE_KEYS.THEME, state.theme);
  }

  function loadTheme() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.THEME);
      if (saved === 'dark' || saved === 'light') {
        state.theme = saved;
      } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        state.theme = 'dark';
      } else {
        state.theme = 'light';
      }
    } catch (err) {
      console.warn('Не удалось прочитать тему из localStorage:', err);
      state.theme = 'light';
    }
  }

  /* ================= Валидация ================= */

  function isValidTransactionObject(tx) {
    return (
      tx &&
      typeof tx === 'object' &&
      typeof tx.id === 'string' &&
      (tx.type === 'income' || tx.type === 'expense') &&
      typeof tx.amount === 'number' &&
      Number.isFinite(tx.amount) &&
      tx.amount > 0 &&
      typeof tx.category === 'string' &&
      typeof tx.date === 'string'
    );
  }

  function validateAmount(value) {
    const normalizedStr = String(value).trim().replace(',', '.');
    const num = Number(normalizedStr);
    if (!Number.isFinite(num) || num <= 0) {
      throw new Error('Введите сумму больше 0');
    }
    const rounded = Math.round(num * 100) / 100;
    if (Math.abs(num - rounded) > 1e-6) {
      throw new Error('Максимум 2 знака после запятой');
    }
    return rounded;
  }

  function validateDate(value) {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new Error('Укажите корректную дату');
    }
    const [year, month, day] = value.split('-').map(Number);
    const dateObj = new Date(year, month - 1, day);
    if (
      dateObj.getFullYear() !== year ||
      dateObj.getMonth() !== month - 1 ||
      dateObj.getDate() !== day
    ) {
      throw new Error('Несуществующая дата');
    }
    return {
      date: value,
      isFuture: value > getTodayIso()
    };
  }

  function validateCategory(value, type) {
    const list = state.categories[type] || [];
    if (!value || !list.includes(value)) {
      throw new Error('Выберите существующую категорию');
    }
    return value;
  }

  /* ================= Операции с транзакциями ================= */

  function addTransaction(data) {
    const amount = validateAmount(data.amount);
    const { date } = validateDate(data.date);
    const category = validateCategory(data.category, data.type);

    const tx = {
      id: generateId(),
      type: data.type === 'income' ? 'income' : 'expense',
      amount,
      category,
      date,
      comment: String(data.comment || '').trim().slice(0, 100),
      createdAt: Date.now()
    };

    state.transactions.push(tx);
    lastAddedId = tx.id;
    saveTransactions();
    renderAll();
    return tx;
  }

  function updateTransaction(id, data) {
    const index = state.transactions.findIndex((tx) => tx.id === id);
    if (index === -1) return null;

    const amount = validateAmount(data.amount);
    const { date } = validateDate(data.date);
    const category = validateCategory(data.category, data.type);

    state.transactions[index] = {
      ...state.transactions[index],
      type: data.type === 'income' ? 'income' : 'expense',
      amount,
      category,
      date,
      comment: String(data.comment || '').trim().slice(0, 100)
    };

    saveTransactions();
    renderAll();
    return state.transactions[index];
  }

  function deleteTransaction(id) {
    state.transactions = state.transactions.filter((tx) => tx.id !== id);
    if (state.editMode === id) {
      resetFormMode();
    }
    saveTransactions();
    renderAll();
  }

  function getTransaction(id) {
    return state.transactions.find((tx) => tx.id === id) || null;
  }

  /* ================= Фильтрация и периоды ================= */

  function filterByPeriod(transactions, period) {
    if (period === 'all') return transactions;

    const todayStr = getTodayIso();
    const [tYear, tMonth, tDay] = todayStr.split('-').map(Number);
    const todayDate = new Date(tYear, tMonth - 1, tDay);

    return transactions.filter((tx) => {
      if (!tx.date) return false;
      if (period === 'month') {
        return tx.date.slice(0, 7) === todayStr.slice(0, 7);
      }
      if (period === 'year') {
        return tx.date.slice(0, 4) === todayStr.slice(0, 4);
      }
      if (period === 'week') {
        const [y, m, d] = tx.date.split('-').map(Number);
        const txDate = new Date(y, m - 1, d);
        const diffDays = (todayDate - txDate) / (1000 * 60 * 60 * 24);
        return diffDays >= 0 && diffDays < 7;
      }
      return true;
    });
  }

  function applyFilters(transactions) {
    const { type, category, sort, search } = state.filters;
    const query = search.trim().toLowerCase();

    const filtered = transactions.filter((tx) => {
      if (type !== 'all' && tx.type !== type) return false;
      if (category !== 'all' && tx.category !== category) return false;
      if (query && !tx.comment.toLowerCase().includes(query)) return false;
      return true;
    });

    filtered.sort((a, b) => {
      switch (sort) {
        case 'date-asc':
          return a.date.localeCompare(b.date) || a.createdAt - b.createdAt;
        case 'amount-desc':
          return b.amount - a.amount || b.date.localeCompare(a.date);
        case 'amount-asc':
          return a.amount - b.amount || b.date.localeCompare(a.date);
        case 'date-desc':
        default:
          return b.date.localeCompare(a.date) || b.createdAt - a.createdAt;
      }
    });

    return filtered;
  }

  /* ================= Рендеринг ================= */

  function renderSummary() {
    if (!dom.balanceValue || !dom.incomeValue || !dom.expenseValue) return;

    const periodTx = filterByPeriod(state.transactions, state.filters.period);

    let income = 0;
    let expense = 0;
    for (const tx of periodTx) {
      if (tx.type === 'income') {
        income += tx.amount;
      } else {
        expense += tx.amount;
      }
    }

    const balance = income - expense;
    dom.incomeValue.textContent = `+${formatCurrency(income)}`;
    dom.expenseValue.textContent = `−${formatCurrency(expense)}`;

    if (balance < 0) {
      dom.balanceValue.textContent = `−${formatCurrency(Math.abs(balance))}`;
      dom.balanceValue.style.color = 'var(--expense)';
    } else {
      dom.balanceValue.textContent = formatCurrency(balance);
      dom.balanceValue.style.color = 'var(--text-primary)';
    }
  }

  function renderCategorySelect(selectEl, type) {
    if (!selectEl) return;
    const previousValue = selectEl.value;
    selectEl.innerHTML = '';

    if (type === 'all') {
      const allOpt = document.createElement('option');
      allOpt.value = 'all';
      allOpt.textContent = 'Все категории';
      selectEl.appendChild(allOpt);

      const merged = Array.from(
        new Set([...state.categories.expense, ...state.categories.income])
      );
      for (const cat of merged) {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = cat;
        selectEl.appendChild(opt);
      }

      if (previousValue && (previousValue === 'all' || merged.includes(previousValue))) {
        selectEl.value = previousValue;
      } else {
        selectEl.value = 'all';
      }
      return;
    }

    const list = state.categories[type] || [];
    for (const cat of list) {
      const opt = document.createElement('option');
      opt.value = cat;
      opt.textContent = cat;
      selectEl.appendChild(opt);
    }

    if (previousValue && list.includes(previousValue)) {
      selectEl.value = previousValue;
    }
  }

  function renderTransactionList() {
    if (!dom.txList) return;
    const items = applyFilters(state.transactions);

    if (items.length === 0) {
      const emptyMessage =
        state.transactions.length === 0
          ? 'Нет транзакций. Добавьте первую!'
          : 'Нет транзакций по заданным фильтрам.';
      dom.txList.innerHTML = `<li class="empty-state">${escapeHtml(emptyMessage)}</li>`;
      lastAddedId = null;
      return;
    }

    const html = items
      .map((tx) => {
        const isIncome = tx.type === 'income';
        const sign = isIncome ? '+' : '−';
        const iconSymbol = isIncome ? '▲' : '▼';
        const isNew = tx.id === lastAddedId ? ' tx-item--new' : '';
        const safeCategory = escapeHtml(tx.category);
        const safeComment = escapeHtml(tx.comment);
        const commentMarkup = safeComment
          ? `<span class="tx-comment" title="${safeComment}">${safeComment}</span>`
          : '';

        return `
          <li class="tx-item${isNew}" data-id="${escapeHtml(tx.id)}">
            <div class="tx-icon tx-icon--${tx.type}" aria-hidden="true">${iconSymbol}</div>
            <div class="tx-info">
              <span class="tx-category">${safeCategory}</span>
              ${commentMarkup}
              <span class="tx-date">${formatDate(tx.date)}</span>
            </div>
            <div class="tx-amount tx-amount--${tx.type}">${sign}${formatCurrency(tx.amount)}</div>
            <div class="tx-actions">
              <button type="button" class="btn-edit" aria-label="Редактировать">✎</button>
              <button type="button" class="btn-delete" aria-label="Удалить">✕</button>
            </div>
          </li>
        `;
      })
      .join('');

    dom.txList.innerHTML = html;
    lastAddedId = null;
  }

  function getExpenseBreakdownForPeriod() {
    const periodTx = filterByPeriod(state.transactions, state.filters.period);
    const totals = new Map();

    for (const tx of periodTx) {
      if (tx.type !== 'expense') continue;
      totals.set(tx.category, (totals.get(tx.category) || 0) + tx.amount);
    }

    return Array.from(totals.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label, value], index) => ({
        label,
        value,
        color: CHART_COLORS[index % CHART_COLORS.length]
      }));
  }

  function createPieChart(data) {
    if (!data || data.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'chart-empty';
      empty.textContent = 'Нет расходов за выбранный период';
      return empty;
    }

    const wrapper = document.createDocumentFragment();
    const total = data.reduce((sum, item) => sum + item.value, 0);

    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('viewBox', '0 0 200 200');
    svg.setAttribute('class', 'pie-svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Круговая диаграмма расходов');

    const cx = 100;
    const cy = 100;
    const r = 85;

    if (data.length === 1) {
      const circle = document.createElementNS(svgNs, 'circle');
      circle.setAttribute('cx', String(cx));
      circle.setAttribute('cy', String(cy));
      circle.setAttribute('r', String(r));
      circle.setAttribute('fill', data[0].color);
      const title = document.createElementNS(svgNs, 'title');
      title.textContent = `${data[0].label}: ${formatCurrency(data[0].value)} (100%)`;
      circle.appendChild(title);
      svg.appendChild(circle);
    } else {
      let currentAngle = -Math.PI / 2;

      for (const item of data) {
        const sliceAngle = (item.value / total) * Math.PI * 2;
        const endAngle = currentAngle + sliceAngle;

        const x1 = cx + r * Math.cos(currentAngle);
        const y1 = cy + r * Math.sin(currentAngle);
        const x2 = cx + r * Math.cos(endAngle);
        const y2 = cy + r * Math.sin(endAngle);
        const largeArc = sliceAngle > Math.PI ? 1 : 0;

        const d = [
          `M ${cx} ${cy}`,
          `L ${x1.toFixed(2)} ${y1.toFixed(2)}`,
          `A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
          'Z'
        ].join(' ');

        const path = document.createElementNS(svgNs, 'path');
        path.setAttribute('d', d);
        path.setAttribute('fill', item.color);

        const percent = Math.round((item.value / total) * 100);
        const title = document.createElementNS(svgNs, 'title');
        title.textContent = `${item.label}: ${formatCurrency(item.value)} (${percent}%)`;
        path.appendChild(title);

        svg.appendChild(path);
        currentAngle = endAngle;
      }
    }

    const legend = document.createElement('div');
    legend.className = 'chart-legend';
    for (const item of data) {
      const percent = Math.round((item.value / total) * 100);
      const legendItem = document.createElement('div');
      legendItem.className = 'legend-item';

      const dot = document.createElement('span');
      dot.className = 'legend-dot';
      dot.style.backgroundColor = item.color;

      const text = document.createElement('span');
      text.textContent = `${item.label} (${percent}%)`;

      legendItem.appendChild(dot);
      legendItem.appendChild(text);
      legend.appendChild(legendItem);
    }

    wrapper.appendChild(svg);
    wrapper.appendChild(legend);
    return wrapper;
  }

  function renderChart() {
    if (!dom.expenseChart) return;
    const breakdown = getExpenseBreakdownForPeriod();
    dom.expenseChart.innerHTML = '';
    dom.expenseChart.appendChild(createPieChart(breakdown));
  }

  function renderTopCategories() {
    if (!dom.topCategories) return;
    const top5 = getExpenseBreakdownForPeriod().slice(0, 5);

    if (top5.length === 0) {
      dom.topCategories.innerHTML = '<li class="empty-state">Нет данных</li>';
      return;
    }

    dom.topCategories.innerHTML = top5
      .map(
        (item) => `
          <li class="top-cat-item">
            <span class="top-cat-name">
              <span class="legend-dot" style="background-color: ${escapeHtml(item.color)}"></span>
              <span>${escapeHtml(item.label)}</span>
            </span>
            <span class="top-cat-amount">${formatCurrency(item.value)}</span>
          </li>
        `
      )
      .join('');
  }

  function renderCategorySettings() {
    renderCategoryList(dom.expenseCatList, 'expense');
    renderCategoryList(dom.incomeCatList, 'income');
  }

  function renderCategoryList(ulEl, type) {
    const list = state.categories[type] || [];
    ulEl.innerHTML = list
      .map((name) => {
        const isRenaming =
          renamingCategory &&
          renamingCategory.type === type &&
          renamingCategory.name === name;
        const safeName = escapeHtml(name);

        if (isRenaming) {
          return `
            <li class="cat-item" data-type="${type}" data-name="${safeName}">
              <input type="text" class="cat-rename-input" value="${safeName}" maxlength="40" aria-label="Новое название категории">
              <div class="cat-actions">
                <button type="button" class="btn-edit cat-save-rename" aria-label="Сохранить">✓</button>
                <button type="button" class="btn-delete cat-cancel-rename" aria-label="Отмена">✕</button>
              </div>
            </li>
          `;
        }

        return `
          <li class="cat-item" data-type="${type}" data-name="${safeName}">
            <span class="cat-name">${safeName}</span>
            <div class="cat-actions">
              <button type="button" class="btn-edit cat-rename-btn" aria-label="Переименовать">✎</button>
              <button type="button" class="btn-delete cat-delete-btn" aria-label="Удалить">✕</button>
            </div>
          </li>
        `;
      })
      .join('');
  }

  function renderAll() {
    renderSummary();
    renderTransactionList();
    renderChart();
    renderTopCategories();
    renderCategorySelect(dom.filterCategory, 'all');
  }

  /* ================= Управление категориями ================= */

  function addCategory(type, rawName) {
    const name = String(rawName || '').trim();
    if (!name) {
      showToast('Введите название категории', 'error');
      return false;
    }

    const list = state.categories[type];
    const exists = list.some((c) => c.toLowerCase() === name.toLowerCase());
    if (exists) {
      showToast('Такая категория уже существует', 'error');
      return false;
    }

    list.push(name);
    saveCategories();
    renderCategorySettings();
    renderCategorySelect(dom.txCategory, getSelectedFormType());
    renderCategorySelect(dom.filterCategory, 'all');
    showToast(`Категория «${name}» добавлена`, 'success');
    return true;
  }

  function renameCategory(type, oldName, rawNewName) {
    const newName = String(rawNewName || '').trim();
    if (!newName) {
      showToast('Название категории не может быть пустым', 'error');
      return false;
    }

    if (oldName === newName) {
      renamingCategory = null;
      renderCategorySettings();
      return true;
    }

    const list = state.categories[type];
    const duplicate = list.some(
      (c) => c.toLowerCase() === newName.toLowerCase() && c !== oldName
    );
    if (duplicate) {
      showToast('Категория с таким названием уже существует', 'error');
      return false;
    }

    const idx = list.indexOf(oldName);
    if (idx === -1) return false;

    list[idx] = newName;
    for (const tx of state.transactions) {
      if (tx.type === type && tx.category === oldName) {
        tx.category = newName;
      }
    }

    if (state.filters.category === oldName) {
      state.filters.category = newName;
    }

    renamingCategory = null;
    saveCategories();
    saveTransactions();
    renderCategorySettings();
    renderCategorySelect(dom.txCategory, getSelectedFormType());
    renderAll();
    showToast('Категория переименована', 'success');
    return true;
  }

  function deleteCategory(type, name) {
    const hasLinked = state.transactions.some(
      (tx) => tx.type === type && tx.category === name
    );
    if (hasLinked) {
      showToast('Нельзя удалить: есть связанные транзакции', 'error');
      return false;
    }

    state.categories[type] = state.categories[type].filter((c) => c !== name);
    saveCategories();
    renderCategorySettings();
    renderCategorySelect(dom.txCategory, getSelectedFormType());
    renderCategorySelect(dom.filterCategory, 'all');
    showToast(`Категория «${name}» удалена`, 'success');
    return true;
  }

  /* ================= Тема ================= */

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    const isDark = state.theme === 'dark';

    if (dom.themeToggle) {
      const iconEl = dom.themeToggle.querySelector('.theme-icon');
      const labelEl = dom.themeToggle.querySelector('.theme-label');
      if (iconEl) iconEl.textContent = isDark ? '☀️' : '🌙';
      if (labelEl) labelEl.textContent = isDark ? 'Светлая' : 'Тёмная';
      dom.themeToggle.setAttribute(
        'aria-label',
        isDark ? 'Включить светлую тему' : 'Включить тёмную тему'
      );
      dom.themeToggle.setAttribute('aria-pressed', String(isDark));
    }

    if (dom.themeChoiceBtns) {
      dom.themeChoiceBtns.forEach((btn) => {
        const active = btn.dataset.themeChoice === state.theme;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }
  }

  function setTheme(theme) {
    if (theme !== 'dark' && theme !== 'light') return;
    state.theme = theme;
    applyTheme();
    saveTheme();
  }

  function toggleTheme() {
    setTheme(state.theme === 'dark' ? 'light' : 'dark');
  }

  /* ================= Модальные окна ================= */

  function getFocusableElements(container) {
    return Array.from(
      container.querySelectorAll(
        'button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => !el.closest('[hidden]'));
  }

  function openModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;

    lastFocusedElement = document.activeElement;
    activeModalId = id;
    modal.hidden = false;

    const focusables = getFocusableElements(modal);
    if (focusables.length > 0) {
      focusables[0].focus();
    }
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (!modal || modal.hidden) return;

    modal.hidden = true;
    activeModalId = null;

    if (id === 'confirm-modal' && confirmResolver) {
      const resolve = confirmResolver;
      confirmResolver = null;
      resolve(null);
    }

    if (id === 'settings-modal') {
      renamingCategory = null;
    }

    if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
      lastFocusedElement.focus();
      lastFocusedElement = null;
    }
  }

  function showConfirm(title, message, options = {}) {
    dom.confirmTitle.textContent = title;
    dom.confirmMessage.textContent = message;
    dom.confirmOk.textContent = options.okText || 'Подтвердить';
    dom.confirmCancel.textContent = options.cancelText || 'Отмена';

    if (options.okVariant === 'primary') {
      dom.confirmOk.className = 'btn btn-primary';
    } else {
      dom.confirmOk.className = 'btn btn-danger';
    }

    openModal('confirm-modal');

    return new Promise((resolve) => {
      confirmResolver = resolve;
    });
  }

  function resolveConfirm(result) {
    const resolve = confirmResolver;
    confirmResolver = null;
    closeModal('confirm-modal');
    if (resolve) {
      resolve(result);
    }
  }

  /* ================= Экспорт, импорт и сброс ================= */

  function exportData() {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      categories: state.categories,
      transactions: state.transactions
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `finance-tracker-backup-${getTodayIso()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('Резервная копия сохранена', 'success');
  }

  function importData(file) {
    if (!file) return;
    const reader = new FileReader();

    reader.onload = async (event) => {
      try {
        const parsed = JSON.parse(event.target.result);
        if (
          !parsed ||
          typeof parsed !== 'object' ||
          !Array.isArray(parsed.transactions) ||
          !parsed.categories ||
          !Array.isArray(parsed.categories.income) ||
          !Array.isArray(parsed.categories.expense)
        ) {
          throw new Error('Неверная структура JSON');
        }

        const validTransactions = parsed.transactions.filter(isValidTransactionObject);
        const validIncomeCats = parsed.categories.income.filter(
          (c) => typeof c === 'string' && c.trim() !== ''
        );
        const validExpenseCats = parsed.categories.expense.filter(
          (c) => typeof c === 'string' && c.trim() !== ''
        );

        const choice = await showConfirm(
          'Импорт данных',
          'Объединить импортированные данные с текущими или заменить их полностью?',
          {
            okText: 'Объединить',
            cancelText: 'Заменить',
            okVariant: 'primary'
          }
        );

        if (choice === null) {
          return;
        }

        if (choice === true) {
          // Объединение данных
          const existingIds = new Set(state.transactions.map((tx) => tx.id));
          for (const tx of validTransactions) {
            if (!existingIds.has(tx.id)) {
              state.transactions.push(tx);
            }
          }
          state.categories.income = Array.from(
            new Set([...state.categories.income, ...validIncomeCats])
          );
          state.categories.expense = Array.from(
            new Set([...state.categories.expense, ...validExpenseCats])
          );
        } else {
          // Полная замена
          state.transactions = validTransactions;
          state.categories = {
            income: validIncomeCats.length ? validIncomeCats : [...DEFAULT_CATEGORIES.income],
            expense: validExpenseCats.length ? validExpenseCats : [...DEFAULT_CATEGORIES.expense]
          };
        }

        saveCategories();
        saveTransactions();
        renderCategorySettings();
        renderCategorySelect(dom.txCategory, getSelectedFormType());
        renderAll();
        showToast('Данные успешно импортированы', 'success');
      } catch (err) {
        console.error('Ошибка импорта:', err);
        showToast('Неверный формат файла', 'error');
      } finally {
        dom.importFile.value = '';
      }
    };

    reader.onerror = () => {
      showToast('Неверный формат файла', 'error');
      dom.importFile.value = '';
    };

    reader.readAsText(file, 'UTF-8');
  }

  async function resetData() {
    const first = await showConfirm(
      'Сброс данных',
      'Вы уверены, что хотите удалить все транзакции и настройки?'
    );
    if (first !== true) return;

    const second = await showConfirm(
      'Подтвердите удаление',
      'Это действие необратимо. Удалить все данные приложения?'
    );
    if (second !== true) return;

    try {
      Object.values(STORAGE_KEYS).forEach((key) => localStorage.removeItem(key));
    } catch (err) {
      console.error('Ошибка очистки localStorage:', err);
    }
    location.reload();
  }

  /* ================= Работа с формой ================= */

  function getSelectedFormType() {
    const checked = document.querySelector('input[name="tx-type"]:checked');
    return checked ? checked.value : 'expense';
  }

  function setSelectedFormType(type) {
    dom.txTypeRadios.forEach((radio) => {
      radio.checked = radio.value === type;
    });
  }

  function clearFormMessages() {
    dom.txAmountError.textContent = '';
    dom.txCategoryError.textContent = '';
    dom.txDateError.textContent = '';
    dom.txDateWarning.textContent = '';
  }

  function checkFutureDateWarning() {
    const val = dom.txDate.value;
    if (val && val > getTodayIso()) {
      dom.txDateWarning.textContent = 'Указана будущая дата';
    } else {
      dom.txDateWarning.textContent = '';
    }
  }

  function resetFormMode() {
    if (!dom.txForm) return;
    const currentType = getSelectedFormType();
    state.editMode = null;
    dom.txEditId.value = '';
    dom.txForm.reset();
    setSelectedFormType(currentType);
    renderCategorySelect(dom.txCategory, currentType);
    dom.txDate.value = getTodayIso();
    dom.txSubmit.textContent = 'Добавить';
    dom.formHeading.textContent = 'Новая транзакция';
    dom.txCancelEdit.hidden = true;
    clearFormMessages();

    if (window.location.search.includes('edit=')) {
      try {
        history.replaceState(null, '', window.location.pathname);
      } catch {
        // Игнорируем в окружениях с ограничениями history API
      }
    }
  }

  function startEditTransaction(id) {
    const tx = getTransaction(id);
    if (!tx) return;

    if (!dom.txForm) {
      window.location.href = `index.html?edit=${encodeURIComponent(id)}`;
      return;
    }

    state.editMode = tx.id;
    dom.txEditId.value = tx.id;
    setSelectedFormType(tx.type);
    renderCategorySelect(dom.txCategory, tx.type);
    dom.txAmount.value = tx.amount;
    dom.txCategory.value = tx.category;
    dom.txDate.value = tx.date;
    dom.txComment.value = tx.comment;
    dom.txSubmit.textContent = 'Сохранить';
    dom.formHeading.textContent = 'Редактирование транзакции';
    dom.txCancelEdit.hidden = false;
    clearFormMessages();
    checkFutureDateWarning();

    dom.txAmount.focus();
    dom.txForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* ================= Обработчики событий ================= */

  function attachEventListeners() {
    // Переключение темы и открытие настроек
    dom.themeToggle.addEventListener('click', toggleTheme);
    dom.themeChoiceBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        setTheme(btn.dataset.themeChoice);
      });
    });
    dom.settingsBtn.addEventListener('click', () => {
      renderCategorySettings();
      openModal('settings-modal');
    });

    // Форма транзакции (на главной странице)
    if (dom.txForm) {
      dom.txTypeRadios.forEach((radio) => {
        radio.addEventListener('change', () => {
          renderCategorySelect(dom.txCategory, getSelectedFormType());
          dom.txCategoryError.textContent = '';
        });
      });

      dom.txDate.addEventListener('change', checkFutureDateWarning);

      dom.txForm.addEventListener('submit', (e) => {
        e.preventDefault();
        clearFormMessages();

        const type = getSelectedFormType();
        const rawAmount = dom.txAmount.value;
        const rawCategory = dom.txCategory.value;
        const rawDate = dom.txDate.value;
        const comment = dom.txComment.value;

        let hasError = false;

        try {
          validateAmount(rawAmount);
        } catch (err) {
          dom.txAmountError.textContent = err.message;
          hasError = true;
        }

        try {
          validateCategory(rawCategory, type);
        } catch (err) {
          dom.txCategoryError.textContent = err.message;
          hasError = true;
        }

        try {
          validateDate(rawDate);
        } catch (err) {
          dom.txDateError.textContent = err.message;
          hasError = true;
        }

        if (hasError) return;

        const payload = {
          type,
          amount: rawAmount,
          category: rawCategory,
          date: rawDate,
          comment
        };

        if (state.editMode) {
          updateTransaction(state.editMode, payload);
          showToast('Транзакция обновлена', 'success');
        } else {
          addTransaction(payload);
          showToast('Транзакция добавлена', 'success');
        }

        resetFormMode();
      });

      dom.txCancelEdit.addEventListener('click', resetFormMode);
    }

    // Список транзакций и фильтры (на странице транзакций)
    if (dom.txList) {
      dom.txList.addEventListener('click', async (e) => {
        const editBtn = e.target.closest('.btn-edit');
        const deleteBtn = e.target.closest('.btn-delete');
        const itemEl = e.target.closest('.tx-item');
        if (!itemEl) return;

        const id = itemEl.dataset.id;
        if (editBtn) {
          startEditTransaction(id);
        } else if (deleteBtn) {
          const confirmed = await showConfirm(
            'Удаление транзакции',
            'Удалить транзакцию?'
          );
          if (confirmed === true) {
            deleteTransaction(id);
            showToast('Транзакция удалена');
          }
        }
      });
    }

    if (dom.filterType) {
      dom.filterType.addEventListener('change', () => {
        state.filters.type = dom.filterType.value;
        renderTransactionList();
      });
    }

    if (dom.filterCategory) {
      dom.filterCategory.addEventListener('change', () => {
        state.filters.category = dom.filterCategory.value;
        renderTransactionList();
      });
    }

    if (dom.sortBy) {
      dom.sortBy.addEventListener('change', () => {
        state.filters.sort = dom.sortBy.value;
        renderTransactionList();
      });
    }

    if (dom.searchInput) {
      dom.searchInput.addEventListener('input', () => {
        state.filters.search = dom.searchInput.value;
        renderTransactionList();
      });
    }

    // Фильтр периода сводки и аналитики
    if (dom.periodFilter) {
      dom.periodFilter.addEventListener('change', () => {
        setPeriodFilter(dom.periodFilter.value);
      });
    }

    if (dom.summaryPeriodFilter) {
      dom.summaryPeriodFilter.addEventListener('change', () => {
        setPeriodFilter(dom.summaryPeriodFilter.value);
      });
    }

    // Добавление категорий в настройках
    dom.addExpenseCatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (addCategory('expense', dom.newExpenseCat.value)) {
        dom.newExpenseCat.value = '';
      }
    });

    dom.addIncomeCatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (addCategory('income', dom.newIncomeCat.value)) {
        dom.newIncomeCat.value = '';
      }
    });

    // Делегирование переименования и удаления категорий
    [dom.expenseCatList, dom.incomeCatList].forEach((listEl) => {
      listEl.addEventListener('click', (e) => {
        const item = e.target.closest('.cat-item');
        if (!item) return;
        const { type, name } = item.dataset;

        if (e.target.closest('.cat-rename-btn')) {
          renamingCategory = { type, name };
          renderCategorySettings();
          const input = listEl.querySelector('.cat-rename-input');
          if (input) input.focus();
        } else if (e.target.closest('.cat-cancel-rename')) {
          renamingCategory = null;
          renderCategorySettings();
        } else if (e.target.closest('.cat-save-rename')) {
          const input = item.querySelector('.cat-rename-input');
          if (input) {
            renameCategory(type, name, input.value);
          }
        } else if (e.target.closest('.cat-delete-btn')) {
          deleteCategory(type, name);
        }
      });

      listEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.classList.contains('cat-rename-input')) {
          e.preventDefault();
          const item = e.target.closest('.cat-item');
          if (item) {
            renameCategory(item.dataset.type, item.dataset.name, e.target.value);
          }
        } else if (e.key === 'Escape' && e.target.classList.contains('cat-rename-input')) {
          e.stopPropagation();
          renamingCategory = null;
          renderCategorySettings();
        }
      });
    });

    // Экспорт / импорт / сброс
    dom.exportBtn.addEventListener('click', exportData);
    dom.importBtn.addEventListener('click', () => dom.importFile.click());
    dom.importFile.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) importData(file);
    });
    dom.resetBtn.addEventListener('click', resetData);

    // Модальное окно подтверждения
    dom.confirmOk.addEventListener('click', () => resolveConfirm(true));
    dom.confirmCancel.addEventListener('click', () => resolveConfirm(false));

    // Закрытие модальных окон по кнопке или фону
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });

    [dom.settingsModal, dom.confirmModal].forEach((modal) => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          closeModal(modal.id);
        }
      });
    });

    // Глобальная клавиатурная навигация (Escape и focus-trap)
    document.addEventListener('keydown', (e) => {
      if (!activeModalId) return;
      const modal = document.getElementById(activeModalId);
      if (!modal || modal.hidden) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        closeModal(activeModalId);
        return;
      }

      if (e.key === 'Tab') {
        const focusables = getFocusableElements(modal);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
  }

  /* ================= Инициализация ================= */

  function init() {
    cacheDom();
    loadTheme();
    applyTheme();
    loadCategories();
    loadTransactions();
    loadPeriod();

    if (dom.txCategory) {
      renderCategorySelect(dom.txCategory, 'expense');
    }
    if (dom.filterCategory) {
      renderCategorySelect(dom.filterCategory, 'all');
    }
    if (dom.txDate) {
      dom.txDate.value = getTodayIso();
    }

    setPeriodFilter(state.filters.period);
    renderTransactionList();
    attachEventListeners();

    if (dom.txForm) {
      const editId = new URLSearchParams(window.location.search).get('edit');
      if (editId) {
        startEditTransaction(editId);
      }
    }
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', () => App.init());
