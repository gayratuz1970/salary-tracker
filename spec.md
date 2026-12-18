# Technical Specification: Finance Tracker Web Application

> **Target model:** Gemini 4 (via Antigravity)
> **Date:** December 14, 2026
> **Purpose:** Build a single-page personal finance tracker using pure HTML, CSS, and JavaScript (no frameworks, no build tools, no backend).

---

## 1. Context and Goals

### 1.1. Product Summary
A client-side web application for manual tracking of personal income and expenses. Data is stored in the browser's `localStorage`. The app must work offline, require no registration, and consist of exactly **three files**: `index.html`, `styles.css`, `app.js`.

### 1.2. Success Criteria
- User can add, edit, and delete transactions (income/expense).
- Transactions persist across page reloads via `localStorage`.
- Balance, total income, and total expense are calculated in real time.
- Expenses and incomes are categorized (default + custom categories).
- UI is responsive (mobile-first, min-width 320px).
- Light and dark themes are supported.
- No console errors during normal use.

---

## 2. Project Structure

```
finance-tracker/
├── index.html      # Semantic markup only
├── styles.css      # All styles, CSS variables, themes, media queries
└── app.js          # All logic, DOM manipulation, localStorage handling
```

**Constraints:**
- No external libraries (no Chart.js, no Lodash, no Moment.js).
- No CDN links.
- No build step. Files must work when opened directly via `file://` or any static server.
- All three files must be UTF-8 encoded.

---

## 3. HTML Specification (`index.html`)

### 3.1. Document Structure

```html
<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="Учёт личных финансов">
  <title>Finance Tracker</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <!-- Structure defined below -->
  <script src="app.js" defer></script>
</body>
</html>
```

### 3.2. Required Layout Blocks

The `<body>` must contain exactly these semantic sections:

#### 3.2.1. Header (`<header>`)
- App title: `<h1>Finance Tracker</h1>`
- Theme toggle button (id=`theme-toggle`, aria-label)
- Settings button (id=`settings-btn`, opens modal)

#### 3.2.2. Summary Section (`<section id="summary">`)
Three cards displaying:
- **Balance** (id=`balance-value`) — income minus expenses
- **Total Income** (id=`income-value`) — green
- **Total Expense** (id=`expense-value`) — red

Each card must have a label and a value.

#### 3.2.3. Transaction Form (`<section id="transaction-form">`)
Form (id=`tx-form`) with:
- Type toggle: two buttons/radio — «Доход» / «Расход» (name=`tx-type`, default=expense)
- Amount input (id=`tx-amount`, type=number, min=0.01, step=0.01, required)
- Category select (id=`tx-category`, required) — options populated dynamically from `localStorage`
- Date input (id=`tx-date`, type=date, required, default=today)
- Comment input (id=`tx-comment`, type=text, maxlength=100, optional)
- Submit button (id=`tx-submit`, text=«Добавить»)
- Hidden field (id=`tx-edit-id`) for edit mode

#### 3.2.4. Analytics Section (`<section id="analytics">`)
- Period selector (id=`period-filter`): week / month / year / all
- SVG-based pie chart container (id=`expense-chart`) — rendered by JS
- Top-5 categories list (id=`top-categories`)

#### 3.2.5. History Section (`<section id="history">`)
- Filters bar:
  - Type filter (id=`filter-type`): all / income / expense
  - Category filter (id=`filter-category`): select populated dynamically
  - Sort (id=`sort-by`): date-desc / date-asc / amount-desc / amount-asc
  - Search input (id=`search-input`, placeholder=«Поиск по комментарию»)
- Transaction list (id=`tx-list`) — `<ul>` of `<li>` items

Each transaction item structure:
```html
<li class="tx-item" data-id="<uuid>">
  <div class="tx-icon"><!-- income ▲ or expense ▼ --></div>
  <div class="tx-info">
    <span class="tx-category">Продукты</span>
    <span class="tx-comment">Пятёрочка</span>
    <span class="tx-date">14.12.2026</span>
  </div>
  <div class="tx-amount">−1 500,00 ₽</div>
  <div class="tx-actions">
    <button class="btn-edit" aria-label="Редактировать">✎</button>
    <button class="btn-delete" aria-label="Удалить">✕</button>
  </div>
</li>
```

#### 3.2.6. Modals
- **Settings modal** (id=`settings-modal`):
  - Manage categories (add/rename/delete for income & expense separately)
  - Export to JSON button (id=`export-btn`)
  - Import from JSON button (id=`import-btn`, with hidden file input)
  - Reset all data button (id=`reset-btn`, requires double confirmation)
  - Close button
- **Confirmation modal** (id=`confirm-modal`): generic confirm dialog with title, message, confirm/cancel buttons.

### 3.3. Accessibility Requirements
- All inputs have associated `<label>` (visually hidden if needed via `.sr-only` class).
- All interactive elements are keyboard-focusable.
- `aria-live="polite"` on summary values for screen reader updates.
- Focus trap inside modals when open.

---

## 4. CSS Specification (`styles.css`)

### 4.1. CSS Variables (Theming)

```css
:root {
  /* Light theme (default) */
  --bg-primary: #ffffff;
  --bg-secondary: #f5f7fa;
  --bg-card: #ffffff;
  --text-primary: #1a1a1a;
  --text-secondary: #6b7280;
  --border: #e5e7eb;
  --accent: #3b82f6;
  --income: #10b981;
  --expense: #ef4444;
  --shadow: 0 1px 3px rgba(0,0,0,0.08);
  --radius: 12px;
  --font: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

[data-theme="dark"] {
  --bg-primary: #0f172a;
  --bg-secondary: #1e293b;
  --bg-card: #1e293b;
  --text-primary: #f1f5f9;
  --text-secondary: #94a3b8;
  --border: #334155;
  --accent: #60a5fa;
  --income: #34d399;
  --expense: #f87171;
  --shadow: 0 1px 3px rgba(0,0,0,0.4);
}
```

### 4.2. Layout Requirements
- Use CSS Grid for main layout: header, summary, form, analytics, history stacked vertically.
- Summary cards: 3-column grid on desktop (≥768px), 1-column on mobile.
- Form: max-width 600px, centered.
- History list: max-width 800px, centered.
- Mobile-first approach; breakpoints at 768px and 1024px.

### 4.3. Component Styles
- **Cards:** `background: var(--bg-card)`, `border-radius: var(--radius)`, `box-shadow: var(--shadow)`, padding 20px.
- **Buttons:** min-height 44px (touch target), `border-radius: 8px`, transition 150ms.
- **Inputs:** min-height 44px, full-width on mobile, border `1px solid var(--border)`.
- **Transaction items:** flex layout, hover state, subtle bottom border.
- **Income amount:** `color: var(--income)`, prefix `+`.
- **Expense amount:** `color: var(--expense)`, prefix `−`.

### 4.4. Animations
- Fade-in for new transactions: `@keyframes fadeIn { from { opacity:0; transform:translateY(-8px); } to { opacity:1; transform:translateY(0); } }`, duration 200ms.
- Modal open: scale from 0.95 to 1, opacity 0 to 1, 200ms.
- Respect `@media (prefers-reduced-motion: reduce)`.

### 4.5. Responsive Rules
- `<768px`: stack all sections vertically, full-width cards, form inputs 100%.
- `≥768px`: summary as 3-column grid, form and history centered.
- `≥1024px`: analytics and history can sit side-by-side if needed (optional).

---

## 5. JavaScript Specification (`app.js`)

### 5.1. Architecture

Use an IIFE or a single namespace object to avoid global pollution:

```js
const App = (() => {
  // private state
  // private methods
  // public API
  return { init };
})();

document.addEventListener('DOMContentLoaded', () => App.init());
```

### 5.2. State Management

Single source of truth — in-memory state synced with `localStorage`:

```js
const state = {
  transactions: [],       // Transaction[]
  categories: {
    income: ['Зарплата', 'Подработка', 'Премия', 'Подарки', 'Инвестиции', 'Прочее'],
    expense: ['Подписки', 'Коммуналка', 'Продукты', 'Аренда', 'Транспорт', 'Здоровье', 'Развлечения', 'Одежда', 'Прочее']
  },
  filters: {
    type: 'all',
    category: 'all',
    sort: 'date-desc',
    search: '',
    period: 'month'
  },
  theme: 'light',
  editMode: null          // transaction id or null
};
```

### 5.3. localStorage Keys
- `ft_transactions` — JSON array
- `ft_categories` — JSON object `{ income: [], expense: [] }`
- `ft_theme` — string `'light'` | `'dark'`

### 5.4. Data Structures

**Transaction:**
```js
{
  id: string,            // crypto.randomUUID()
  type: 'income' | 'expense',
  amount: number,        // positive, up to 2 decimals
  category: string,
  date: string,          // 'YYYY-MM-DD'
  comment: string,       // may be empty
  createdAt: number      // Date.now()
}
```

### 5.5. Required Functions

#### Storage
- `saveTransactions()` — serialize `state.transactions` to `localStorage`.
- `loadTransactions()` — parse from `localStorage`, fallback to `[]`.
- `saveCategories()` — serialize `state.categories`.
- `loadCategories()` — parse, fallback to defaults.
- `saveTheme()` / `loadTheme()` — persist theme.

#### Transactions
- `addTransaction(data)` — validate, generate id, push, save, re-render.
- `updateTransaction(id, data)` — find by id, merge, save, re-render.
- `deleteTransaction(id)` — filter out, save, re-render.
- `getTransaction(id)` — return transaction object.

#### Validation
- `validateAmount(value)` — must be number > 0, max 2 decimals, return normalized number or throw.
- `validateDate(value)` — must be valid ISO date, warn if > today (allow but show warning).
- `validateCategory(value, type)` — must exist in `state.categories[type]`.

#### Rendering
- `renderSummary()` — compute totals for selected period, update 3 summary cards.
- `renderCategorySelect(selectEl, type)` — populate `<select>` with categories for given type.
- `renderTransactionList()` — apply filters/sort/search, generate `<li>` items.
- `renderChart()` — compute expense breakdown by category for selected period, render SVG pie chart.
- `renderTopCategories()` — top 5 expense categories with amounts.

#### Filters
- `applyFilters(transactions)` — return filtered+sorted array based on `state.filters`.

#### Chart (SVG, no libraries)
- `createPieChart(data)` where `data = [{ label, value, color }]`.
- Use `<svg viewBox="0 0 200 200">` with `<path>` elements computed via trigonometry.
- Include legend below chart.
- Handle edge case: single category = full circle.
- Handle edge case: empty data = show placeholder text «Нет расходов».

#### Categories Management
- `addCategory(type, name)` — validate uniqueness, push, save, re-render selects.
- `renameCategory(type, oldName, newName)` — update all transactions using it, update list.
- `deleteCategory(type, name)` — block if transactions exist (show error), otherwise remove.

#### Theme
- `toggleTheme()` — flip `state.theme`, set `data-theme` on `<html>`, save.
- `applyTheme()` — set `data-theme` attribute on load.

#### Modals
- `openModal(id)` / `closeModal(id)` — toggle visibility, manage focus trap.
- `showConfirm(title, message)` — returns Promise<boolean>.

#### Export / Import
- `exportData()` — combine transactions + categories into JSON, trigger download as `finance-tracker-backup-YYYY-MM-DD.json`.
- `importData(file)` — parse JSON, validate structure, merge or replace (ask user), save, re-render.
- `resetData()` — clear all `ft_*` keys after double confirmation, reload page.

#### Utilities
- `formatCurrency(amount)` — use `new Intl.NumberFormat('ru-RU', { style:'currency', currency:'RUB' })`.
- `formatDate(isoString)` — return `DD.MM.YYYY`.
- `escapeHtml(str)` — prevent XSS when rendering user input.
- `generateId()` — wrapper around `crypto.randomUUID()`.

### 5.6. Event Handling

Use **event delegation** on `#tx-list` for edit/delete buttons.
Attach listeners:
- `#tx-form` submit → add or update transaction.
- `#theme-toggle` click → toggle theme.
- `#settings-btn` click → open settings modal.
- `#filter-type`, `#filter-category`, `#sort-by`, `#search-input` input/change → re-render list.
- `#period-filter` change → re-render summary + chart.
- `#export-btn`, `#import-btn`, `#reset-btn` → corresponding actions.
- Form type toggle → update category select options.

### 5.7. Initialization Flow

```
DOMContentLoaded
  → loadTheme() + applyTheme()
  → loadCategories()
  → loadTransactions()
  → renderCategorySelect(form select, 'expense')
  → renderCategorySelect(filter select, 'all')
  → set default date to today
  → renderSummary()
  → renderTransactionList()
  → renderChart()
  → renderTopCategories()
  → attach all event listeners
```

---

## 6. User Flows

### 6.1. Add Expense
1. User selects «Расход» toggle.
2. Category select shows expense categories.
3. User enters amount, picks category, date, optional comment.
4. Clicks «Добавить».
5. Validation runs → on success: transaction added, list re-renders with fade-in, summary updates, chart updates.
6. Form resets (except type toggle).

### 6.2. Edit Transaction
1. User clicks ✎ on transaction item.
2. Form populates with transaction data, `#tx-edit-id` set, submit button text → «Сохранить».
3. User modifies fields, clicks «Сохранить».
4. Transaction updated, form resets to add mode.

### 6.3. Delete Transaction
1. User clicks ✕.
2. Confirm modal appears: «Удалить транзакцию?».
3. On confirm → transaction removed, list re-renders.

### 6.4. Add Custom Category
1. User opens settings modal.
2. In «Категории расходов» block, enters name, clicks «Добавить».
3. Category appears in list and in form's select.

---

## 7. Edge Cases and Error Handling

| Case | Handling |
|------|----------|
| `localStorage` full or blocked | Show toast «Не удалось сохранить данные. Проверьте настройки браузера.» |
| Invalid JSON in `localStorage` | Reset to defaults, log warning, notify user |
| Amount = 0 or negative | Block submit, show inline error |
| Date in the future | Allow, but show small warning text under input |
| Empty transaction list | Show placeholder «Нет транзакций. Добавьте первую!» |
| Empty chart data | Show «Нет расходов за выбранный период» |
| Import with invalid structure | Reject, show error «Неверный формат файла» |
| Delete category with linked transactions | Block, show «Нельзя удалить: есть связанные транзакции» |
| XSS attempt in comment | Escape via `escapeHtml()` before rendering |
| Very long comment | Truncate in list view (CSS `text-overflow: ellipsis`), show full in tooltip |

---

## 8. Acceptance Criteria

The implementation is complete when ALL of the following are true:

- [ ] Three files exist: `index.html`, `styles.css`, `app.js`.
- [ ] Opening `index.html` in a browser shows the app with no console errors.
- [ ] Adding an income updates balance and income total.
- [ ] Adding an expense updates balance and expense total.
- [ ] Refreshing the page preserves all transactions.
- [ ] Editing a transaction updates it correctly.
- [ ] Deleting a transaction (with confirmation) removes it.
- [ ] Default categories (9 expense, 6 income) are present on first load.
- [ ] User can add a custom category and use it in a new transaction.
- [ ] Filters (type, category, search) and sort work correctly.
- [ ] Period selector (week/month/year/all) updates summary and chart.
- [ ] Pie chart renders correctly for expense breakdown.
- [ ] Top-5 categories list displays correctly.
- [ ] Theme toggle switches between light and dark; choice persists.
- [ ] Export produces a valid JSON file.
- [ ] Import restores data from a valid JSON file.
- [ ] Reset clears all data after double confirmation.
- [ ] Layout is usable on 320px-wide screens.
- [ ] All interactive elements are keyboard-accessible.
- [ ] No external dependencies, no CDN links, no build step required.

---

## 9. Constraints and Non-Goals

### Must NOT include:
- Backend / server code
- Database integration
- User authentication
- Third-party libraries (Chart.js, Bootstrap, jQuery, etc.)
- Build tools (Webpack, Vite, etc.)
- Automatic bank statement import
- Recurring transactions (deferred to v2.0)
- Multi-currency support (only ₽)
- Cloud sync

### Deferred to future versions:
- PWA manifest and service worker
- Budget limits per category
- Notifications / reminders
- Multi-language support

---

## 10. Delivery Format

Provide the complete contents of three files:

1. **`index.html`** — full HTML document.
2. **`styles.css`** — complete stylesheet with variables, themes, responsive rules.
3. **`app.js`** — complete JavaScript with all functions listed above.

Each file should be presented in its own fenced code block with the correct language tag. Do not omit any part — the output must be copy-paste runnable.

---

## 11. Quality Checklist for the Model

Before finalizing output, verify:
- All IDs referenced in JS exist in HTML.
- All CSS classes used in JS exist in CSS.
- No undefined variables or functions.
- `localStorage` calls wrapped in try/catch where appropriate.
- User input is escaped before DOM insertion.
- Numbers formatted with `Intl.NumberFormat`.
- Dates formatted consistently as `DD.MM.YYYY`.
- Comments in code are in Russian (matching UI language).

---

**End of Specification**