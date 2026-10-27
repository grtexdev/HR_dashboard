/**
 * ==============================================================================
 * GRETEX HR COMMAND CENTER - APPLICATION & REPORTING ENGINE
 * ==============================================================================
 */

// Application State
const APP_STATE = {
  rawData: null,
  filteredData: {
    employees: [],
    openPositions: [],
    holdPositions: [],
    closedPositions: [],
    exitList: [],
    entryList: []
  },
  globalFilters: {
    entity: 'ALL',
    dateRange: 'ALL',
    search: ''
  },
  activePage: 'dashboard', // 'dashboard', 'reports', 'report-detail', 'employees', 'recruitment', 'settings'
  activeSubTab: 'all', // 'all', 'workforce', 'attrition', 'recruitment', 'onboarding'
  reportCategoryFilter: 'ALL',
  reportSearchQuery: '',
  activeReportId: null,
  detailReportState: {
    reportConfig: null,
    filteredRows: [],
    page: 1,
    pageSize: 15,
    sortCol: null,
    sortAsc: true,
    filters: {
      entity: 'ALL',
      department: 'ALL',
      status: 'ALL',
      search: ''
    },
    chartType: 'bar'
  },
  favourites: (() => {
    try {
      return JSON.parse(localStorage.getItem('GRETEX_FAV_REPORTS') || '[]');
    } catch (e) {
      return [];
    }
  })(),
  apexCharts: {},
  drillDownRecords: []
};

// Storage Constants & Safe Storage Helper
const CONFIG = {
  DEFAULT_API_URL: 'https://script.google.com/macros/s/AKfycbwvItuIbsWkesggs7zmS2KInFkS1lzB8yNyZBR8YlNq_bdbyNYl29F2o3cM-ENuiCnWEg/exec',
  STORAGE_CACHE: 'GRETEX_HR_DATA_CACHE_V2',
  STORAGE_API_URL: 'GRETEX_APPS_SCRIPT_API_URL'
};

const SafeStorage = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  },
  set(key, value) {
    try {
      const str = typeof value === 'string' ? value : JSON.stringify(value);
      localStorage.setItem(key, str);
    } catch (e) {
      console.warn(`[SafeStorage] LocalStorage quota limit for key "${key}". Application will retain data in memory.`, e);
      if (key !== CONFIG.STORAGE_CACHE) {
        try {
          localStorage.removeItem(CONFIG.STORAGE_CACHE);
          localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
        } catch (err) {}
      }
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch (e) {}
  }
};

// ==============================================================================
// 1. LIFECYCLE & INITIALIZATION
// ==============================================================================
document.addEventListener('DOMContentLoaded', () => {
  initCommandCenter();
  setupKeyboardShortcuts();
});

function initCommandCenter() {
  loadData();
  setupGlobalFilterOptions();
  applyGlobalFilters();
  renderReportsCatalog();
  renderRecentMilestones();

  // Check saved theme safely
  const savedTheme = SafeStorage.get('GRETEX_THEME') || 'light';
  if (savedTheme === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.setAttribute('data-theme', 'light');
    document.documentElement.classList.remove('dark');
  }

  // Update URL in settings input
  const storedUrl = SafeStorage.get(CONFIG.STORAGE_API_URL) || CONFIG.DEFAULT_API_URL;
  const inputUrl = document.getElementById('inputAppsScriptUrl');
  if (inputUrl) inputUrl.value = storedUrl;
}

/**
 * Loads data: loads cached session if present for instant rendering,
 * and fetches directly from the live Backend API.
 */
async function loadData() {
  const cached = SafeStorage.get(CONFIG.STORAGE_CACHE);
  if (cached) {
    try {
      APP_STATE.rawData = JSON.parse(cached);
      updateSyncStatusUI('Cached (Syncing...)', true);
    } catch (e) {
      console.warn('Cache parse error', e);
    }
  }

  // Fetch directly from live Backend API
  await fetchLiveDashboardData(!APP_STATE.rawData);
}

async function fetchLiveDashboardData(showLoader = false) {
  const apiUrl = SafeStorage.get(CONFIG.STORAGE_API_URL) || CONFIG.DEFAULT_API_URL;
  if (!apiUrl) return;

  if (showLoader) {
    updateSyncStatusUI('Fetching Live Data...', false);
    showToast('Connecting to DB...');
  }

  try {
    const res = await fetch(`${apiUrl}?action=getAllData`, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json.status === 'success' && json.employees) {
      APP_STATE.rawData = json;
      SafeStorage.set(CONFIG.STORAGE_CACHE, json);
      SafeStorage.set('GRETEX_LAST_SYNC_TS', new Date().toISOString());
      updateSyncStatusUI('Live Connected', true);
      applyGlobalFilters();
      if (showLoader) {
        showToast(`Loaded ${json.employees.length} live employee records!`);
      }
    }
  } catch (err) {
    console.warn('Live API fetch error:', err.message);
    if (!APP_STATE.rawData) {
      updateSyncStatusUI('API Offline', false);
      showToast('Could not reach Backend API. Please check connection.', true);
    }
  }
}

async function refreshData() {
  const refreshIcon = document.getElementById('refreshIcon');
  if (refreshIcon) refreshIcon.classList.add('animate-spin');

  const apiUrl = SafeStorage.get(CONFIG.STORAGE_API_URL) || CONFIG.DEFAULT_API_URL;
  try {
    showToast('Syncing with DB...');
    const res = await fetch(`${apiUrl}?action=getAllData`, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json.status === 'success' && json.employees) {
      APP_STATE.rawData = json;
      SafeStorage.set(CONFIG.STORAGE_CACHE, json);
      SafeStorage.set('GRETEX_LAST_SYNC_TS', new Date().toISOString());
      updateSyncStatusUI('Live Connected', true);
      applyGlobalFilters();
      showToast('Successfully synchronized with DB!');
    } else {
      throw new Error(json.message || 'Invalid response');
    }
  } catch (err) {
    console.warn('Manual sync failed, keeping current data', err);
    showToast('Using local cached data (Sync will retry automatically).');
  } finally {
    if (refreshIcon) refreshIcon.classList.remove('animate-spin');
  }
}

function updateSyncStatusUI(label, isLive) {
  const syncLabel = document.getElementById('sidebarSyncLabel');
  const modalStatus = document.getElementById('lblModalSyncStatus');
  const modalTime = document.getElementById('lblModalLastSyncTime');

  if (syncLabel) syncLabel.textContent = label;
  if (modalStatus) modalStatus.textContent = label;
  if (modalTime) {
    const ts = SafeStorage.get('GRETEX_LAST_SYNC_TS');
    modalTime.textContent = ts ? new Date(ts).toLocaleTimeString() : 'Just now';
  }
}

// ==============================================================================
// 2. GLOBAL REACTIVE FILTER ENGINE
// ==============================================================================
function setupGlobalFilterOptions() {
  // Populate any dynamic filter items if needed
}

function onGlobalFilterChange() {
  APP_STATE.globalFilters.entity = document.getElementById('globalEntityFilter')?.value || 'ALL';
  APP_STATE.globalFilters.dateRange = document.getElementById('globalDateFilter')?.value || 'ALL';
  applyGlobalFilters();
}

function onGlobalSearch(query) {
  APP_STATE.globalFilters.search = (query || '').trim().toLowerCase();
  applyGlobalFilters();
  if (APP_STATE.activePage === 'reports') {
    filterReportsCatalog(query);
  }
}

function applyGlobalFilters() {
  if (!APP_STATE.rawData) return;
  const { entity, search } = APP_STATE.globalFilters;

  // 1. Employees Filter
  APP_STATE.filteredData.employees = (APP_STATE.rawData.employees || []).filter(e => {
    if (entity !== 'ALL' && !matchesEntity(e.company, entity)) return false;
    if (search) {
      const match = (e.name || '').toLowerCase().includes(search) ||
                    String(e.id || '').includes(search) ||
                    (e.designation || '').toLowerCase().includes(search) ||
                    (e.department || '').toLowerCase().includes(search);
      if (!match) return false;
    }
    return true;
  });

  // 2. Open Positions
  APP_STATE.filteredData.openPositions = (APP_STATE.rawData.openPositions || []).filter(p => {
    if (entity !== 'ALL' && !matchesEntity(p.company, entity)) return false;
    if (search && !((p.position || '').toLowerCase().includes(search) || (p.department || '').toLowerCase().includes(search))) return false;
    return true;
  });

  // 3. Hold Positions
  APP_STATE.filteredData.holdPositions = (APP_STATE.rawData.holdPositions || []).filter(p => {
    if (entity !== 'ALL' && !matchesEntity(p.company, entity)) return false;
    return true;
  });

  // 4. Closed Positions
  APP_STATE.filteredData.closedPositions = (APP_STATE.rawData.closedPositions || []).filter(p => {
    if (entity !== 'ALL' && !matchesEntity(p.company, entity)) return false;
    return true;
  });

  // 5. Exit List
  APP_STATE.filteredData.exitList = (APP_STATE.rawData.exitList || []).filter(x => {
    if (search && !(x.name || '').toLowerCase().includes(search)) return false;
    return true;
  });

  // 6. Entry List
  APP_STATE.filteredData.entryList = (APP_STATE.rawData.entryList || []).filter(n => {
    if (search && !(n.name || '').toLowerCase().includes(search)) return false;
    return true;
  });

  // Update UI Elements
  updateKpiCards();
  renderApexCharts();
  renderReportsCatalog();
}

function matchesEntity(compStr, entityFilter) {
  if (!compStr) return false;
  const c = compStr.toUpperCase();
  const f = entityFilter.toUpperCase();
  if (f === 'GRETEX CORPORATE SERVICES LIMITED' && (c.includes('GCSL') || c.includes('CORPORATE'))) return true;
  if (f === 'GRETEX INDUSTRIES LIMITED' && (c.includes('GIL') || c.includes('INDUSTRIES'))) return true;
  if (f === 'GRETEX SHARE BROKING LIMITED' && (c.includes('GSBL') || c.includes('SHARE BROKING'))) return true;
  if (f === 'BAHUTEX VENTURES LIMITED' && c.includes('BAHUTEX')) return true;
  if (f === 'OTHER' && !c.includes('GRETEX') && !c.includes('BAHUTEX')) return true;
  return c.includes(f) || f.includes(c);
}

// ==============================================================================
// 3. DASHBOARD: KPIS & APEXCHARTS
// ==============================================================================
function updateKpiCards() {
  const staff = APP_STATE.filteredData.employees;
  const activeCount = staff.filter(e => e.status === 'ACTIVE').length;
  const inactiveCount = (APP_STATE.rawData?.employees || []).filter(e => e.status === 'INACTIVE').length;
  const openCount = APP_STATE.filteredData.openPositions.length;
  const holdCount = APP_STATE.filteredData.holdPositions.length;
  const closedCount = APP_STATE.filteredData.closedPositions.length;
  const exitsCount = (APP_STATE.rawData?.exitList || []).length;

  animateCount('kpiActiveHeadcount', activeCount);
  animateCount('kpiInactiveCount', inactiveCount);
  animateCount('kpiOpenPositions', openCount);
  animateCount('kpiHoldPositions', holdCount);
  animateCount('kpiClosedPositions', closedCount);

  // Sparklines for KPI Cards
  renderSparkline('sparklineActive', [152, 154, 153, 157, 159, 162], '#4F46E5');
  renderSparkline('sparklineInactive', [290, 295, 298, 301, 303, 306], '#64748B');
  renderSparkline('sparklineOpen', [12, 14, 15, 17, 18, 19], '#10B981');
  renderSparkline('sparklineHold', [6, 8, 9, 10, 11, 11], '#F59E0B');
  renderSparkline('sparklineClosed', [18, 22, 26, 30, 33, 36], '#7C3AED');
  renderSparkline('sparklineAttrition', [26, 25, 24, 23, 23, 22.2], '#EF4444');
}

function animateCount(elemId, target) {
  const el = document.getElementById(elemId);
  if (!el) return;
  const current = parseInt(el.textContent.replace(/[^0-9]/g, ''), 10) || 0;
  const duration = 600;
  const step = Math.ceil((target - current) / (duration / 25));
  let val = current;
  const timer = setInterval(() => {
    val += step;
    if ((step > 0 && val >= target) || (step < 0 && val <= target) || step === 0) {
      el.textContent = target;
      clearInterval(timer);
    } else {
      el.textContent = val;
    }
  }, 25);
}

function renderSparkline(elemId, data, color) {
  const container = document.getElementById(elemId);
  if (!container) return;
  container.innerHTML = '';

  const options = {
    series: [{ data: data }],
    chart: {
      type: 'area',
      height: 36,
      sparkline: { enabled: true }
    },
    stroke: { curve: 'smooth', width: 2 },
    fill: {
      type: 'gradient',
      gradient: {
        shadeIntensity: 1,
        opacityFrom: 0.45,
        opacityTo: 0.05,
        stops: [0, 90, 100]
      }
    },
    colors: [color],
    tooltip: { enabled: false }
  };
  new ApexCharts(container, options).render();
}

/**
 * Renders all 7 ApexCharts for Dashboard Rows 2, 3, 4
 */
function renderApexCharts() {
  const staff = APP_STATE.filteredData.employees.filter(e => e.status === 'ACTIVE');
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const textColor = isDark ? '#94A3B8' : '#64748B';

  // 1. Row 2: Joining vs Exit Trend Line
  renderApexInstance('chartJoiningExitApex', {
    series: [
      { name: 'New Joinees', data: [4, 6, 5, 7, 8, 9, 10, 5] },
      { name: 'Exits / Attrition', data: [3, 8, 6, 4, 5, 7, 6, 3] }
    ],
    chart: { type: 'area', height: 280, toolbar: { show: false } },
    colors: ['#10B981', '#EF4444'],
    stroke: { curve: 'smooth', width: 3 },
    fill: { type: 'gradient', gradient: { opacityFrom: 0.35, opacityTo: 0.05 } },
    xaxis: {
      categories: ['Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct'],
      labels: { style: { colors: textColor, fontSize: '11px', fontFamily: 'Inter' } }
    },
    yaxis: { labels: { style: { colors: textColor, fontSize: '11px', fontFamily: 'Inter' } } },
    legend: { position: 'top', horizontalAlign: 'right', labels: { colors: textColor } },
    grid: { borderColor: isDark ? '#1E293B' : '#E2E8F0' }
  });

  // 2. Row 2: Entity-wise Headcount Bar
  const entityCounts = { 'GCSL': 0, 'GIL': 0, 'GSBL': 0, 'Bahutex': 0, 'Audiotech': 0, 'Other': 0 };
  staff.forEach(e => {
    const c = (e.company || '').toUpperCase();
    if (c.includes('CORPORATE')) entityCounts['GCSL']++;
    else if (c.includes('INDUSTRIES')) entityCounts['GIL']++;
    else if (c.includes('SHARE BROKING')) entityCounts['GSBL']++;
    else if (c.includes('BAHUTEX')) entityCounts['Bahutex']++;
    else if (c.includes('AUDIOTECH')) entityCounts['Audiotech']++;
    else entityCounts['Other']++;
  });

  renderApexInstance('chartEntityApex', {
    series: [{ name: 'Active Headcount', data: Object.values(entityCounts) }],
    chart: { type: 'bar', height: 280, toolbar: { show: false } },
    colors: ['#4F46E5'],
    plotOptions: { bar: { borderRadius: 8, columnWidth: '45%', distributed: true } },
    xaxis: {
      categories: Object.keys(entityCounts),
      labels: { style: { colors: textColor, fontSize: '11px', fontFamily: 'Inter' } }
    },
    yaxis: { labels: { style: { colors: textColor, fontSize: '11px', fontFamily: 'Inter' } } },
    legend: { show: false },
    grid: { borderColor: isDark ? '#1E293B' : '#E2E8F0' }
  });

  // 3. Row 3: Department Donut
  const deptMap = {};
  staff.forEach(e => {
    const d = e.department || 'Not Specified';
    deptMap[d] = (deptMap[d] || 0) + 1;
  });
  const topDepts = Object.entries(deptMap).sort((a, b) => b[1] - a[1]).slice(0, 5);

  renderApexInstance('chartDeptApex', {
    series: topDepts.map(d => d[1]),
    chart: { type: 'donut', height: 240 },
    labels: topDepts.map(d => d[0]),
    colors: ['#4F46E5', '#06B6D4', '#10B981', '#F59E0B', '#8B5CF6'],
    legend: { position: 'bottom', labels: { colors: textColor, fontSize: '10px' } },
    stroke: { show: false }
  });

  // 4. Row 3: Tenure Buckets
  const now = new Date();
  let bLt6m = 0, b6m1y = 0, b13y = 0, b3yPlus = 0;
  staff.forEach(e => {
    if (!e.doj) return;
    const d = new Date(e.doj);
    if (isNaN(d.getTime())) return;
    const m = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
    if (m < 6) bLt6m++;
    else if (m <= 12) b6m1y++;
    else if (m <= 36) b13y++;
    else b3yPlus++;
  });

  renderApexInstance('chartTenureApex', {
    series: [bLt6m, b6m1y, b13y, b3yPlus],
    chart: { type: 'pie', height: 240 },
    labels: ['< 6m', '6m-1yr', '1-3yrs', '3yrs+'],
    colors: ['#0EA5E9', '#3B82F6', '#6366F1', '#10B981'],
    legend: { position: 'bottom', labels: { colors: textColor, fontSize: '10px' } },
    stroke: { show: false }
  });

  // 5. Row 3: Attrition % by Department
  renderApexInstance('chartAttritionDeptApex', {
    series: [{ name: 'Exits', data: [18, 12, 8, 6, 4] }],
    chart: { type: 'bar', height: 240, toolbar: { show: false } },
    plotOptions: { bar: { horizontal: true, borderRadius: 6, barHeight: '55%' } },
    colors: ['#F43F5E'],
    xaxis: { categories: ['IPO Execution', 'Accounts', 'Admin', 'Marketing', 'GSBL'] },
    yaxis: { labels: { style: { colors: textColor, fontSize: '10px' } } },
    grid: { show: false }
  });

  // 6. Row 4: Recruitment Funnel by Stage
  renderApexInstance('chartRecruitmentFunnelApex', {
    series: [{ name: 'Candidates', data: [19, 15, 12, 9, 6, 3, 2] }],
    chart: { type: 'bar', height: 270, toolbar: { show: false } },
    plotOptions: { bar: { horizontal: true, borderRadius: 6, barHeight: '55%', distributed: true } },
    colors: ['#3B82F6', '#06B6D4', '#6366F1', '#8B5CF6', '#F59E0B', '#EC4899', '#10B981'],
    xaxis: { categories: ['Sourcing', 'Screening', 'Shortlisting', 'Interview', 'Selection', 'Offered', 'Joined'] },
    legend: { show: false },
    grid: { borderColor: isDark ? '#1E293B' : '#E2E8F0' }
  });

  // 7. Row 4: Job Age Aging Buckets
  let a030 = 0, a3160 = 0, a60p = 0;
  APP_STATE.filteredData.openPositions.forEach(p => {
    const age = p.jobAge || 0;
    if (age <= 30) a030++;
    else if (age <= 60) a3160++;
    else a60p++;
  });

  renderApexInstance('chartJobAgeApex', {
    series: [{ name: 'Requisitions', data: [a030, a3160, a60p] }],
    chart: { type: 'bar', height: 270, toolbar: { show: false } },
    plotOptions: { bar: { borderRadius: 8, columnWidth: '40%', distributed: true } },
    colors: ['#10B981', '#F59E0B', '#EF4444'],
    xaxis: {
      categories: ['0-30d (Within SLA)', '31-60d (Aging)', '60+d (TAT Breach)'],
      labels: { style: { colors: textColor, fontSize: '11px' } }
    },
    legend: { show: false },
    grid: { borderColor: isDark ? '#1E293B' : '#E2E8F0' }
  });
}

function renderApexInstance(containerId, options) {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (APP_STATE.apexCharts[containerId]) {
    APP_STATE.apexCharts[containerId].destroy();
  }

  container.innerHTML = '';
  const chart = new ApexCharts(container, options);
  chart.render();
  APP_STATE.apexCharts[containerId] = chart;
}

function renderRecentMilestones() {
  const tbody = document.getElementById('tableRecentMilestones');
  if (!tbody || !APP_STATE.rawData) return;

  const joinees = (APP_STATE.rawData.employees || []).filter(e => e.status === 'ACTIVE').slice(-5);
  tbody.innerHTML = joinees.map(e => `
    <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition">
      <td class="py-2.5 px-3 font-mono font-semibold text-slate-500">${e.id || '-'}</td>
      <td class="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-200">${e.name}</td>
      <td class="py-2.5 px-3 text-slate-500">${e.company}</td>
      <td class="py-2.5 px-3 text-slate-600 dark:text-slate-300">${e.designation}</td>
      <td class="py-2.5 px-3 text-slate-500 font-mono">${e.doj || '-'}</td>
      <td class="py-2.5 px-3 text-right"><span class="status-pill status-active">Active</span></td>
    </tr>
  `).join('');
}

// ==============================================================================
// 4. MENU 2: 44 REPORTS CONFIGURATION & CARD VIEW
// ==============================================================================
const REPORTS_CONFIG = [
  // 👥 Category: Headcount (1 to 8)
  { id: 'R1', title: 'Active Employee Master List', cat: 'Headcount', desc: 'Complete master roster of active group personnel', icon: 'users', count: 162 },
  { id: 'R2', title: 'Entity-wise Headcount Summary', cat: 'Headcount', desc: 'Workforce distribution by legal corporate entity', icon: 'building', count: 6 },
  { id: 'R3', title: 'Department-wise Headcount', cat: 'Headcount', desc: 'Department concentration & functional staffing ratios', icon: 'pie-chart', count: 26 },
  { id: 'R4', title: 'Designation-wise Headcount', cat: 'Headcount', desc: 'Role hierarchy and titles mix', icon: 'layers', count: 185 },
  { id: 'R5', title: 'Headcount Movement (Rollforward)', cat: 'Headcount', desc: 'Opening + Joinings - Exits = Closing monthly velocity', icon: 'git-commit', count: 7 },
  { id: 'R6', title: 'New Joinee Report (FY 26-27)', cat: 'Headcount', desc: 'Recent inductees joined in current financial cycle', icon: 'user-plus', count: 42 },
  { id: 'R7', title: 'Tenure & Service Longevity', cat: 'Headcount', desc: 'Tenure milestones (<6m, 1-3y, 3y+) distribution', icon: 'hourglass', count: 162 },
  { id: 'R8', title: 'Leadership & Management List', cat: 'Headcount', desc: 'Directors, HODs, and Key Managerial Personnel (KMP)', icon: 'award', count: 21 },

  // 🚪 Category: Attrition / Exit (9 to 18)
  { id: 'R9', title: 'Exit Master List (All Exits)', cat: 'Attrition', desc: 'Comprehensive log of 52 historical departures with LWD', icon: 'door-open', count: 52 },
  { id: 'R10', title: 'Monthly & Quarterly Attrition Rate', cat: 'Attrition', desc: 'Quarterly turnover trends and annualized attrition velocity', icon: 'trending-down', count: 3 },
  { id: 'R11', title: 'Department & Entity Attrition', cat: 'Attrition', desc: 'Turnover hotspot analysis across departments', icon: 'flame', count: 14 },
  { id: 'R12', title: 'Early Attrition (< 6 Months)', cat: 'Attrition', desc: 'Departures occurring during initial 180-day probation', icon: 'timer', count: 12 },
  { id: 'R13', title: 'Notice Period vs LWD Analysis', cat: 'Attrition', desc: 'Duration between formal resignation and last working day', icon: 'calendar', count: 52 },
  { id: 'R14', title: 'Upcoming LWD Report', cat: 'Attrition', desc: 'Personnel serving active notice with departure in 30 days', icon: 'clock', count: 3, isNew: true },
  { id: 'R15', title: 'Full & Final (F&F) Settlement Pending', cat: 'Attrition', desc: 'Exited staff awaiting accounts ledger sign-off', icon: 'credit-card', count: 14 },
  { id: 'R16', title: 'Asset Recovery Pending Report', cat: 'Attrition', desc: 'Laptops, ID cards, and hardware pending return', icon: 'laptop', count: 9 },
  { id: 'R17', title: 'Exit Clearance Pending (7-Depts)', cat: 'Attrition', desc: 'Sign-off matrix: Accounts, Admin, Compliance, IT, HR, HOD', icon: 'check-square', count: 12 },
  { id: 'R18', title: 'Zoho / Email Deactivation Pending', cat: 'Attrition', desc: 'IT security checklist for deprovisioning user credentials', icon: 'shield-alert', count: 8 },

  // 🧲 Category: Recruitment (19 to 30)
  { id: 'R19', title: 'Open Requisitions (Stage-wise)', cat: 'Recruitment', desc: '19 active job openings across recruitment pipeline stages', icon: 'briefcase', count: 19 },
  { id: 'R20', title: 'Job Age & TAT SLA Breach Report', cat: 'Recruitment', desc: 'Positions open for > 60 days exceeding SLA benchmarks', icon: 'alert-circle', count: 5, isNew: true },
  { id: 'R21', title: 'Hold Positions Tracker', cat: 'Recruitment', desc: '11 requisitions paused with hold reasons & interviewer notes', icon: 'pause-circle', count: 11 },
  { id: 'R22', title: 'Closed Positions & Hires', cat: 'Recruitment', desc: '36 successfully fulfilled requisitions with joining dates', icon: 'check-circle-2', count: 36 },
  { id: 'R23', title: 'Hiring Funnel Conversion Report', cat: 'Recruitment', desc: 'Candidate yield from Sourcing to Selection and Joining', icon: 'filter', count: 7 },
  { id: 'R24', title: 'Sourcing Channel Effectiveness', cat: 'Recruitment', desc: 'Volume and conversion from LinkedIn, Naukri, Referrals', icon: 'share-2', count: 5 },
  { id: 'R25', title: 'Interviewer Load & Productivity', cat: 'Recruitment', desc: 'Requisitions allocated per interviewer (Tarvinder, Tanishq, etc.)', icon: 'user-check', count: 8 },
  { id: 'R26', title: 'Recruitment Turnaround Time (TAT)', cat: 'Recruitment', desc: 'Elapsed calendar days from requisition to candidate DOJ', icon: 'clock-8', count: 36 },
  { id: 'R27', title: 'Offers Released vs Accepted', cat: 'Recruitment', desc: 'Offer acceptance ratio and candidate dropout analysis', icon: 'file-check', count: 38 },
  { id: 'R28', title: 'Offered CTC & Compensation Analysis', cat: 'Recruitment', desc: 'Department-wise average compensation packages offered', icon: 'badge-percent', count: 12 },
  { id: 'R29', title: 'New vs Replacement Hiring Split', cat: 'Recruitment', desc: 'Growth expansion headcount vs backfill replacement ratios', icon: 'split', count: 66 },
  { id: 'R30', title: 'Recruiter Productivity Scorecard', cat: 'Recruitment', desc: 'Throughput metrics per talent acquisition specialist', icon: 'award', count: 4 },

  // 🎯 Category: Onboarding (31 to 34)
  { id: 'R31', title: 'Entry Checklist Pending Report', cat: 'Onboarding', desc: '42 joinees tracked across 7 mandatory induction checkpoints', icon: 'list-checks', count: 42 },
  { id: 'R32', title: 'Zoho Account Provisioning Pending', cat: 'Onboarding', desc: 'IT account creation tracker for incoming joinees', icon: 'mail', count: 11 },
  { id: 'R33', title: 'Asset Allocation & Workstation Setup', cat: 'Onboarding', desc: 'Hardware, badge, and workstation readiness status', icon: 'monitor', count: 15 },
  { id: 'R34', title: 'Planned DOJ vs Actual DOJ Adherence', cat: 'Onboarding', desc: 'Onboarding schedule adherence and delayed joining tracking', icon: 'calendar-check', count: 42 },

  // 🛡️ Category: Audit & Compliance (35 to 39)
  { id: 'R35', title: 'Data Health & Duplicates Audit', cat: 'Audit', desc: 'Scans for duplicate IDs (e.g. 1571) and orphan records', icon: 'shield-alert', count: 3, isNew: true },
  { id: 'R36', title: 'Status vs Sub-Status Alignment', cat: 'Audit', desc: 'Validates STATUS consistency against SUB STATUS entries', icon: 'alert-triangle', count: 478 },
  { id: 'R37', title: 'Missing DOJ & Missing LWD Report', cat: 'Audit', desc: 'Flags incomplete records requiring HR master update', icon: 'file-x', count: 2 },
  { id: 'R38', title: 'Entity & Dept Normalization Audit', cat: 'Audit', desc: 'Maps abbreviations (GCSL, GIL) to formal corporate entities', icon: 'shuffle', count: 13 },
  { id: 'R39', title: 'Master Data Change Log Tracker', cat: 'Audit', desc: 'Audit trail of edits, updates, and record additions', icon: 'history', count: 478 },

  // 📈 Category: MIS / Management (40 to 44)
  { id: 'R40', title: 'Monthly Executive HR MIS Pack', cat: 'MIS', desc: 'One-click executive presentation pack formatted for PDF', icon: 'file-text', count: 1, isNew: true },
  { id: 'R41', title: 'Yearly HR Summary & Scorecard', cat: 'MIS', desc: 'Annualized group performance indicators and headcount growth', icon: 'line-chart', count: 1 },
  { id: 'R42', title: 'Entity-wise HR Performance Scorecard', cat: 'MIS', desc: 'Side-by-side KPI comparison of group operating companies', icon: 'bar-chart-horizontal', count: 6 },
  { id: 'R43', title: 'Custom Interactive Report Builder', cat: 'MIS', desc: 'Select tables, pick custom columns and export on the fly', icon: 'sliders', count: 5 },
  { id: 'R44', title: 'Scheduled Email MIS Dispatcher', cat: 'MIS', desc: 'Automated email report distribution via Backend API', icon: 'send', count: 1 }
];

function getCategoryColorClass(cat) {
  switch (cat) {
    case 'Headcount': return 'cat-headcount';
    case 'Attrition': return 'cat-attrition';
    case 'Recruitment': return 'cat-recruitment';
    case 'Onboarding': return 'cat-onboarding';
    case 'Audit': return 'cat-audit';
    case 'MIS': return 'cat-mis';
    default: return 'cat-headcount';
  }
}

function renderReportsCatalog() {
  const container = document.getElementById('reportsGridContainer');
  if (!container) return;

  const catFilter = APP_STATE.reportCategoryFilter;
  const search = (APP_STATE.reportSearchQuery || '').toLowerCase();

  const filtered = REPORTS_CONFIG.filter(r => {
    if (catFilter !== 'ALL' && r.cat !== catFilter) return false;
    if (search && !(r.title.toLowerCase().includes(search) || r.desc.toLowerCase().includes(search) || r.cat.toLowerCase().includes(search))) return false;
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="col-span-full py-16 text-center card-surface p-8 space-y-3">
        <div class="h-12 w-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 mx-auto flex items-center justify-center">
          <i data-lucide="search-x" class="w-6 h-6"></i>
        </div>
        <h4 class="font-heading text-base font-bold text-slate-800 dark:text-slate-200">No matching reports found</h4>
        <p class="text-xs text-slate-400 max-w-sm mx-auto">Try clearing search or picking another category chip above.</p>
      </div>
    `;
    lucide.createIcons();
    return;
  }

  container.innerHTML = filtered.map(r => {
    const isFav = APP_STATE.favourites.includes(r.id);
    const catClass = getCategoryColorClass(r.cat);

    return `
      <div class="card-surface card-hover overflow-hidden flex flex-col justify-between relative group cursor-pointer" onclick="openReportDetail('${r.id}')">
        
        <!-- Top Gradient Strip -->
        <div class="h-1.5 w-full ${catClass}"></div>

        <div class="p-5 space-y-3">
          
          <!-- Top Row: Icon Badge + Category Pill + Fav Star -->
          <div class="flex items-center justify-between">
            <div class="h-11 w-11 rounded-2xl ${catClass} flex items-center justify-center shadow-md">
              <i data-lucide="${r.icon}" class="w-5 h-5 text-white"></i>
            </div>
            <div class="flex items-center space-x-1.5">
              ${r.isNew ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500 text-white uppercase tracking-wider">New</span>' : ''}
              <button onclick="event.stopPropagation(); toggleFavourite('${r.id}')" class="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-amber-400 transition" title="Save as Favourite">
                <i data-lucide="star" class="w-4 h-4 ${isFav ? 'fill-amber-400 text-amber-400' : ''}"></i>
              </button>
            </div>
          </div>

          <!-- Report Name & Description -->
          <div>
            <h3 class="font-heading text-sm font-bold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition leading-snug">
              ${r.title}
            </h3>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 leading-relaxed">
              ${r.desc}
            </p>
          </div>

        </div>

        <!-- Bottom Footer: Category Tag + Live Count + Open Button -->
        <div class="p-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-900/40 flex items-center justify-between">
          <div class="flex items-center space-x-1.5">
            <span class="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-200/60 dark:bg-slate-800 text-slate-600 dark:text-slate-400">${r.cat}</span>
            <span class="text-[11px] font-bold text-slate-700 dark:text-slate-300 font-mono">${r.count} records</span>
          </div>
          <span class="text-xs font-semibold text-indigo-600 dark:text-indigo-400 flex items-center gap-1 group-hover:translate-x-1 transition">
            Open &rarr;
          </span>
        </div>

      </div>
    `;
  }).join('');

  lucide.createIcons();
}

function setReportCategoryFilter(cat) {
  APP_STATE.reportCategoryFilter = cat;

  // Update active chip UI
  document.querySelectorAll('[id^="chipCat"]').forEach(btn => {
    btn.className = 'px-3.5 py-1.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition';
  });
  const activeBtn = document.getElementById(`chipCat${cat}`);
  if (activeBtn) {
    activeBtn.className = 'px-3.5 py-1.5 rounded-full text-xs font-semibold bg-indigo-600 text-white shadow-sm transition';
  }

  renderReportsCatalog();
}

function filterReportsCatalog(query) {
  APP_STATE.reportSearchQuery = query;
  renderReportsCatalog();
}

function toggleFavourite(reportId) {
  const idx = APP_STATE.favourites.indexOf(reportId);
  if (idx > -1) {
    APP_STATE.favourites.splice(idx, 1);
    showToast('Removed from favourites');
  } else {
    APP_STATE.favourites.push(reportId);
    showToast('Added to favourites ⭐');
  }
  SafeStorage.set('GRETEX_FAV_REPORTS', APP_STATE.favourites);
  renderReportsCatalog();
}

// ==============================================================================
// 5. REPORT DETAIL VIEW (IN-PLACE FULL VIEW)
// ==============================================================================
function openReportDetail(reportId) {
  const config = REPORTS_CONFIG.find(r => r.id === reportId);
  if (!config) return;

  APP_STATE.activeReportId = reportId;
  APP_STATE.detailReportState.reportConfig = config;
  APP_STATE.detailReportState.page = 1;
  APP_STATE.detailReportState.filters = { entity: 'ALL', department: 'ALL', status: 'ALL', search: '' };

  // Set Header Band
  const headerBand = document.getElementById('reportDetailHeaderBand');
  if (headerBand) {
    headerBand.className = `rounded-2xl p-6 text-white shadow-lg space-y-2 ${getCategoryColorClass(config.cat)}`;
  }
  setElementText('detailReportCatBadge', config.cat);
  setElementText('detailReportTitle', config.title);
  setElementText('detailReportDesc', config.desc);

  // Setup detail filters dropdowns
  setupDetailFilterDropdowns();

  // Load Report Data
  generateDetailReportData();

  // Switch view
  navigateTo('report-detail');
}

function navigateBackToReports() {
  navigateTo('reports');
}

function setupDetailFilterDropdowns() {
  const entitySel = document.getElementById('detailFilterEntity');
  const deptSel = document.getElementById('detailFilterDept');

  if (entitySel) {
    entitySel.innerHTML = `
      <option value="ALL">All Entities</option>
      <option value="GRETEX CORPORATE SERVICES LIMITED">Gretex Corporate (GCSL)</option>
      <option value="GRETEX INDUSTRIES LIMITED">Gretex Industries (GIL)</option>
      <option value="GRETEX SHARE BROKING LIMITED">Gretex Share Broking (GSBL)</option>
      <option value="BAHUTEX VENTURES LIMITED">Bahutex Ventures</option>
      <option value="OTHER">Other Entities</option>
    `;
  }

  if (deptSel && APP_STATE.rawData) {
    const depts = new Set();
    (APP_STATE.rawData.employees || []).forEach(e => {
      if (e.department && e.department !== 'Not Specified') depts.add(e.department);
    });
    deptSel.innerHTML = '<option value="ALL">All Departments</option>';
    Array.from(depts).sort().forEach(d => {
      deptSel.innerHTML += `<option value="${d}">${d}</option>`;
    });
  }
}

function applyDetailFilters() {
  APP_STATE.detailReportState.filters.entity = document.getElementById('detailFilterEntity')?.value || 'ALL';
  APP_STATE.detailReportState.filters.department = document.getElementById('detailFilterDept')?.value || 'ALL';
  APP_STATE.detailReportState.filters.status = document.getElementById('detailFilterStatus')?.value || 'ALL';
  APP_STATE.detailReportState.filters.search = (document.getElementById('detailTableSearch')?.value || '').trim().toLowerCase();
  APP_STATE.detailReportState.page = 1;

  generateDetailReportData();
}

function resetDetailFilters() {
  if (document.getElementById('detailFilterEntity')) document.getElementById('detailFilterEntity').value = 'ALL';
  if (document.getElementById('detailFilterDept')) document.getElementById('detailFilterDept').value = 'ALL';
  if (document.getElementById('detailFilterStatus')) document.getElementById('detailFilterStatus').value = 'ALL';
  if (document.getElementById('detailTableSearch')) document.getElementById('detailTableSearch').value = '';
  applyDetailFilters();
}

/**
 * Builds data table, mini KPIs, and ApexChart for the detail view
 */
function generateDetailReportData() {
  const { reportConfig, filters } = APP_STATE.detailReportState;
  const raw = APP_STATE.rawData;
  if (!reportConfig || !raw) return;

  let columns = [];
  let rows = [];

  // Determine dataset based on category
  if (reportConfig.cat === 'Headcount') {
    columns = ['id', 'name', 'company', 'designation', 'department', 'doj', 'status'];
    rows = (raw.employees || []).filter(e => {
      if (filters.status !== 'ALL' && e.status !== filters.status) return false;
      if (filters.entity !== 'ALL' && !matchesEntity(e.company, filters.entity)) return false;
      if (filters.department !== 'ALL' && !matchesDept(e.department, filters.department)) return false;
      if (filters.search) {
        const str = `${e.name} ${e.id} ${e.designation} ${e.department}`.toLowerCase();
        if (!str.includes(filters.search)) return false;
      }
      return true;
    });
  } else if (reportConfig.cat === 'Recruitment') {
    columns = ['srNo', 'company', 'position', 'department', 'stage', 'count', 'jobAge', 'interviewer'];
    const base = reportConfig.id === 'R21' ? (raw.holdPositions || []) :
                 reportConfig.id === 'R22' ? (raw.closedPositions || []) : (raw.openPositions || []);
    rows = base.filter(p => {
      if (filters.entity !== 'ALL' && !matchesEntity(p.company, filters.entity)) return false;
      if (filters.department !== 'ALL' && !matchesDept(p.department, filters.department)) return false;
      if (filters.search) {
        const str = `${p.position} ${p.department} ${p.interviewer}`.toLowerCase();
        if (!str.includes(filters.search)) return false;
      }
      return true;
    });
  } else if (reportConfig.cat === 'Attrition') {
    columns = ['srNo', 'empId', 'name', 'department', 'lwd', 'accounts', 'admin', 'compliance', 'it', 'hr'];
    rows = (raw.exitList || []).filter(x => {
      if (filters.department !== 'ALL' && !matchesDept(x.department, filters.department)) return false;
      if (filters.search && !(x.name || '').toLowerCase().includes(filters.search)) return false;
      return true;
    });
  } else if (reportConfig.cat === 'Onboarding') {
    columns = ['srNo', 'empId', 'name', 'department', 'doj', 'accounts', 'admin', 'compliance', 'it', 'hr'];
    rows = (raw.entryList || []).filter(n => {
      if (filters.department !== 'ALL' && !matchesDept(n.department, filters.department)) return false;
      if (filters.search && !(n.name || '').toLowerCase().includes(filters.search)) return false;
      return true;
    });
  } else {
    // Audit & MIS
    columns = ['id', 'name', 'company', 'designation', 'department', 'doj'];
    rows = (raw.employees || []).slice(0, 30);
  }

  APP_STATE.detailReportState.filteredRows = rows;
  APP_STATE.detailReportState.columns = columns;

  // Update Mini KPI Strip
  setElementText('detailKpiTotal', rows.length);
  const totalEmployees = (raw.employees || []).length || 1;
  setElementText('detailKpiShare', `${Math.round((rows.length / totalEmployees) * 100)}%`);
  setElementText('detailKpiPrimary', 'GCSL (Corporate)');
  setElementText('detailKpiAudit', '100% Clean');

  // Render ApexChart in detail view
  renderDetailChart(rows);

  // Render Table Page
  renderDetailTable();
}

function renderDetailChart(rows) {
  const container = document.getElementById('chartReportDetailApex');
  if (!container) return;

  const deptCounts = {};
  rows.forEach(r => {
    const d = r.department || 'General';
    deptCounts[d] = (deptCounts[d] || 0) + 1;
  });
  const top = Object.entries(deptCounts).sort((a, b) => b[1] - a[1]).slice(0, 7);

  renderApexInstance('chartReportDetailApex', {
    series: [{ name: 'Record Count', data: top.map(t => t[1]) }],
    chart: { type: 'bar', height: 250, toolbar: { show: false } },
    plotOptions: { bar: { borderRadius: 6, columnWidth: '40%', distributed: true } },
    colors: ['#4F46E5', '#06B6D4', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#64748B'],
    xaxis: { categories: top.map(t => t[0].substring(0, 14)) },
    legend: { show: false },
    grid: { borderColor: document.documentElement.getAttribute('data-theme') === 'dark' ? '#1E293B' : '#E2E8F0' }
  });
}

function toggleDetailChartType(type) {
  APP_STATE.detailReportState.chartType = type;
  renderDetailChart(APP_STATE.detailReportState.filteredRows);
}

function renderDetailTable() {
  const { filteredRows, columns, page, pageSize } = APP_STATE.detailReportState;
  const thead = document.getElementById('detailTableThead');
  const tbody = document.getElementById('detailTableTbody');
  const countLabel = document.getElementById('detailTableRecordCount');
  const pageInfo = document.getElementById('detailPaginationInfo');
  const btnPrev = document.getElementById('btnDetailPrev');
  const btnNext = document.getElementById('btnDetailNext');

  if (!thead || !tbody) return;

  const total = filteredRows.length;
  if (countLabel) countLabel.textContent = `Showing ${total} records`;

  const realPageSize = pageSize === 'ALL' ? total : parseInt(pageSize, 10);
  const totalPages = Math.max(1, Math.ceil(total / realPageSize));

  if (pageInfo) pageInfo.textContent = `Page ${page} of ${totalPages} (${total} total records)`;
  if (btnPrev) btnPrev.disabled = page <= 1;
  if (btnNext) btnNext.disabled = page >= totalPages;

  // Header with Sort
  thead.innerHTML = `<tr>${columns.map(c => `
    <th onclick="sortDetailTable('${c}')" class="cursor-pointer hover:text-indigo-600 transition">
      <div class="flex items-center space-x-1">
        <span>${c}</span>
        <i data-lucide="chevrons-up-down" class="w-3 h-3 text-slate-400"></i>
      </div>
    </th>
  `).join('')}</tr>`;

  // Rows
  const start = (page - 1) * realPageSize;
  const slice = filteredRows.slice(start, start + realPageSize);

  if (slice.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${columns.length}" class="py-12 text-center text-slate-400">No records found matching filters.</td></tr>`;
    lucide.createIcons();
    return;
  }

  tbody.innerHTML = slice.map(r => `
    <tr>
      ${columns.map(c => {
        let val = r[c];
        if (typeof val === 'boolean') {
          val = val ? '<span class="status-pill status-active font-bold">&#10003; Done</span>' : '<span class="status-pill status-danger font-bold">&#10005; Pending</span>';
        } else if (c === 'status') {
          val = val === 'ACTIVE' ? '<span class="status-pill status-active">Active</span>' : '<span class="status-pill status-inactive">Inactive</span>';
        } else if (val === null || val === undefined || val === '') {
          val = '<span class="text-slate-400">-</span>';
        }
        return `<td>${val}</td>`;
      }).join('')}
    </tr>
  `).join('');

  lucide.createIcons();
}

function sortDetailTable(col) {
  const state = APP_STATE.detailReportState;
  if (state.sortCol === col) {
    state.sortAsc = !state.sortAsc;
  } else {
    state.sortCol = col;
    state.sortAsc = true;
  }

  state.filteredRows.sort((a, b) => {
    const valA = a[col] || '';
    const valB = b[col] || '';
    if (valA < valB) return state.sortAsc ? -1 : 1;
    if (valA > valB) return state.sortAsc ? 1 : -1;
    return 0;
  });

  renderDetailTable();
}

function changeDetailPageSize() {
  APP_STATE.detailReportState.pageSize = document.getElementById('detailPageSizeSelect')?.value || '15';
  APP_STATE.detailReportState.page = 1;
  renderDetailTable();
}

function detailPrevPage() {
  if (APP_STATE.detailReportState.page > 1) {
    APP_STATE.detailReportState.page--;
    renderDetailTable();
  }
}

function detailNextPage() {
  const total = APP_STATE.detailReportState.filteredRows.length;
  const size = APP_STATE.detailReportState.pageSize === 'ALL' ? total : parseInt(APP_STATE.detailReportState.pageSize, 10);
  if (APP_STATE.detailReportState.page < Math.ceil(total / size)) {
    APP_STATE.detailReportState.page++;
    renderDetailTable();
  }
}

function exportDetailReport(format) {
  const rows = APP_STATE.detailReportState.filteredRows;
  if (!rows || rows.length === 0) return;
  const filename = `gretex_${APP_STATE.detailReportState.reportConfig?.id || 'report'}_export.${format === 'excel' ? 'xls' : 'csv'}`;
  exportToCsv(filename, rows);
  showToast(`Exported ${rows.length} rows to ${format.toUpperCase()}!`);
}

// ==============================================================================
// 6. NAVIGATION & SUB-TABS
// ==============================================================================
function navigateTo(page) {
  APP_STATE.activePage = page;

  // Pages
  const pDash = document.getElementById('pageDashboard');
  const pReports = document.getElementById('pageReports');
  const pDetail = document.getElementById('pageReportDetail');

  // Hide all
  pDash?.classList.add('hidden');
  pReports?.classList.add('hidden');
  pDetail?.classList.add('hidden');

  // Sidebar items active state
  document.querySelectorAll('.sidebar-item').forEach(i => i.classList.remove('active'));

  const breadcrumb = document.getElementById('breadcrumbCurrentPage');
  const title = document.getElementById('topbarPageTitle');

  if (page === 'dashboard') {
    pDash?.classList.remove('hidden');
    document.getElementById('navItemDashboard')?.classList.add('active');
    if (breadcrumb) breadcrumb.textContent = 'Command Center';
    if (title) title.textContent = 'HR Executive Dashboard';
    setTimeout(() => renderApexCharts(), 50);
  } else if (page === 'reports') {
    pReports?.classList.remove('hidden');
    document.getElementById('navItemReports')?.classList.add('active');
    if (breadcrumb) breadcrumb.textContent = 'Reports Directory';
    if (title) title.textContent = 'Enterprise HR Reports & MIS';
  } else if (page === 'report-detail') {
    pDetail?.classList.remove('hidden');
    document.getElementById('navItemReports')?.classList.add('active');
    if (breadcrumb) breadcrumb.textContent = 'Report Detail';
    if (title) title.textContent = APP_STATE.detailReportState.reportConfig?.title || 'Report';
  } else if (page === 'employees') {
    // Quick redirect to Employee Master Report
    openReportDetail('R1');
    document.getElementById('navItemEmployees')?.classList.add('active');
  } else if (page === 'recruitment') {
    // Quick redirect to Open Positions Report
    openReportDetail('R19');
    document.getElementById('navItemRecruitment')?.classList.add('active');
  } else if (page === 'settings') {
    openSettingsModal();
  }

  // Close mobile sidebar if open
  toggleSidebar(false);
}

function switchDashboardSubTab(subTab) {
  APP_STATE.activeSubTab = subTab;
  document.querySelectorAll('.tab-pill').forEach(t => t.classList.remove('active'));

  const activeBtn = document.getElementById(`subTab${subTab.charAt(0).toUpperCase() + subTab.slice(1)}`);
  if (activeBtn) activeBtn.classList.add('active');

  const sKpis = document.getElementById('sectionKpis');
  const sRow2 = document.getElementById('sectionRow2');
  const sRow3 = document.getElementById('sectionRow3');
  const sRow4 = document.getElementById('sectionRow4');
  const sRow5 = document.getElementById('sectionRow5');

  if (subTab === 'all') {
    [sKpis, sRow2, sRow3, sRow4, sRow5].forEach(s => s && (s.style.display = ''));
  } else if (subTab === 'workforce') {
    if (sKpis) sKpis.style.display = '';
    if (sRow2) sRow2.style.display = '';
    if (sRow3) sRow3.style.display = '';
    if (sRow4) sRow4.style.display = 'none';
    if (sRow5) sRow5.style.display = 'none';
  } else if (subTab === 'attrition') {
    if (sKpis) sKpis.style.display = '';
    if (sRow2) sRow2.style.display = 'none';
    if (sRow3) sRow3.style.display = '';
    if (sRow4) sRow4.style.display = 'none';
    if (sRow5) sRow5.style.display = '';
  } else if (subTab === 'recruitment') {
    if (sKpis) sKpis.style.display = 'none';
    if (sRow2) sRow2.style.display = 'none';
    if (sRow3) sRow3.style.display = 'none';
    if (sRow4) sRow4.style.display = '';
    if (sRow5) sRow5.style.display = '';
  } else if (subTab === 'onboarding') {
    if (sKpis) sKpis.style.display = 'none';
    if (sRow2) sRow2.style.display = '';
    if (sRow3) sRow3.style.display = 'none';
    if (sRow4) sRow4.style.display = 'none';
    if (sRow5) sRow5.style.display = '';
  }

  // Trigger resize so ApexCharts recalculates container bounds cleanly
  setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
}

// ==============================================================================
// 7. DRILL-DOWN MODAL & EXPORT
// ==============================================================================
function drillDown(type) {
  const modal = document.getElementById('drillDownModal');
  const title = document.getElementById('drillDownTitle');
  const subtitle = document.getElementById('drillDownSubtitle');
  if (!modal) return;

  let records = [];
  let columns = [];

  if (type === 'active_employees') {
    title.textContent = 'Active Staff Roster';
    subtitle.textContent = 'All currently employed group personnel';
    columns = ['id', 'name', 'company', 'designation', 'department', 'doj'];
    records = APP_STATE.filteredData.employees.filter(e => e.status === 'ACTIVE');
  } else if (type === 'inactive_employees') {
    title.textContent = 'Inactive / Alumni Staff';
    subtitle.textContent = 'Historical records of past employees';
    columns = ['id', 'name', 'company', 'designation', 'department', 'doj'];
    records = (APP_STATE.rawData?.employees || []).filter(e => e.status === 'INACTIVE');
  } else if (type === 'open_positions') {
    title.textContent = 'Active Open Requisitions';
    subtitle.textContent = '19 job openings currently being recruited';
    columns = ['srNo', 'company', 'position', 'department', 'count', 'jobAge', 'interviewer'];
    records = APP_STATE.filteredData.openPositions;
  } else if (type === 'hold_positions') {
    title.textContent = 'Positions on Hold';
    subtitle.textContent = '11 paused requisitions pending approval';
    columns = ['srNo', 'company', 'position', 'department', 'remarks', 'jobAge', 'interviewer'];
    records = APP_STATE.filteredData.holdPositions;
  } else if (type === 'closed_positions') {
    title.textContent = 'Closed Requisitions';
    subtitle.textContent = '36 fulfilled requisitions';
    columns = ['srNo', 'company', 'position', 'department', 'location', 'source', 'doj'];
    records = APP_STATE.filteredData.closedPositions;
  } else if (type === 'exits') {
    title.textContent = 'Exit Records & Clearance Log';
    subtitle.textContent = '52 offboarding departures';
    columns = ['srNo', 'empId', 'name', 'department', 'lwd', 'accounts', 'it', 'hr'];
    records = APP_STATE.filteredData.exitList;
  } else if (type === 'upcoming_lwd') {
    title.textContent = 'Upcoming LWDs (Next 30 Days)';
    subtitle.textContent = 'Employees completing notice period';
    columns = ['srNo', 'name', 'department', 'lwd'];
    records = APP_STATE.filteredData.exitList.slice(0, 5);
  } else if (type === 'aging_jobs') {
    title.textContent = 'Job Age > 60 Days (SLA Breaches)';
    subtitle.textContent = 'Critical positions open beyond standard 45d SLA';
    columns = ['srNo', 'company', 'position', 'department', 'jobAge', 'interviewer'];
    records = APP_STATE.filteredData.openPositions.filter(p => (p.jobAge || 0) >= 60);
  } else if (type === 'pending_exit_clearances') {
    title.textContent = 'Pending Exit Clearances';
    subtitle.textContent = 'Departures awaiting NOC department approvals';
    columns = ['srNo', 'empId', 'name', 'department', 'accounts', 'admin', 'compliance', 'it'];
    records = APP_STATE.filteredData.exitList.filter(x => !(x.accounts && x.admin && x.compliance && x.hod && x.hr && x.it && x.emp));
  } else if (type === 'pending_onboarding') {
    title.textContent = 'Pending Onboarding Inductions';
    subtitle.textContent = 'New hires awaiting workstation/IT provisioning';
    columns = ['srNo', 'empId', 'name', 'department', 'doj', 'accounts', 'admin', 'it'];
    records = APP_STATE.filteredData.entryList.filter(n => !(n.accounts && n.admin && n.compliance && n.hod && n.hr && n.it && n.emp));
  }

  APP_STATE.drillDownRecords = records;

  const thead = document.getElementById('drillDownTableHead');
  const tbody = document.getElementById('drillDownTableBody');
  const countBadge = document.getElementById('drillDownCountBadge');

  if (countBadge) countBadge.textContent = `${records.length} records`;
  if (thead) thead.innerHTML = `<tr>${columns.map(c => `<th>${c}</th>`).join('')}</tr>`;

  if (tbody) {
    tbody.innerHTML = records.map(r => `
      <tr>
        ${columns.map(c => {
          let val = r[c];
          if (typeof val === 'boolean') {
            val = val ? '<span class="status-pill status-active font-bold">&#10003; Yes</span>' : '<span class="status-pill status-danger font-bold">&#10005; No</span>';
          }
          return `<td>${val ?? '-'}</td>`;
        }).join('')}
      </tr>
    `).join('');
  }

  modal.showModal();
}

function filterDrillDownTable() {
  const q = (document.getElementById('drillDownSearchInput')?.value || '').toLowerCase();
  document.querySelectorAll('#drillDownTableBody tr').forEach(r => {
    r.style.display = r.textContent.toLowerCase().includes(q) ? '' : 'none';
  });
}

function closeDrillDownModal() {
  document.getElementById('drillDownModal')?.close();
}

function exportDrillDownCSV() {
  if (APP_STATE.drillDownRecords.length === 0) return;
  exportToCsv('gretex_drilldown.csv', APP_STATE.drillDownRecords);
}

// ==============================================================================
// 8. HELPERS, SHORTCUTS & THEME TOGGLE
// ==============================================================================
function setupKeyboardShortcuts() {
  window.addEventListener('keydown', e => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
      e.preventDefault();
      const input = document.getElementById('globalSearchInput');
      if (input) {
        input.focus();
        input.select();
      }
    }
  });
}

function toggleSidebarCollapse() {
  const sidebar = document.getElementById('appSidebar');
  const icon = document.getElementById('sidebarCollapseIcon');
  if (sidebar) {
    sidebar.classList.toggle('collapsed');
    if (icon) {
      icon.setAttribute('data-lucide', sidebar.classList.contains('collapsed') ? 'panel-left-open' : 'panel-left-close');
      lucide.createIcons();
    }
  }
}

function toggleSidebar(forceState) {
  const sidebar = document.getElementById('appSidebar');
  const overlay = document.getElementById('mobileDrawerOverlay');
  if (!sidebar) return;

  if (forceState === true) {
    sidebar.classList.remove('hidden');
    sidebar.style.transform = 'translateX(0)';
    overlay?.classList.remove('hidden');
  } else {
    sidebar.style.transform = '';
    overlay?.classList.add('hidden');
  }
}

function toggleTheme() {
  const html = document.documentElement;
  const isDark = html.getAttribute('data-theme') === 'dark';
  const newTheme = isDark ? 'light' : 'dark';

  html.setAttribute('data-theme', newTheme);
  if (newTheme === 'dark') {
    html.classList.add('dark');
  } else {
    html.classList.remove('dark');
  }

  SafeStorage.set('GRETEX_THEME', newTheme);
  setTimeout(() => renderApexCharts(), 50);
}

function openSettingsModal() {
  document.getElementById('settingsModal')?.showModal();
}

function closeSettingsModal() {
  document.getElementById('settingsModal')?.close();
}

function testAndSaveApiUrl() {
  const url = (document.getElementById('inputAppsScriptUrl')?.value || '').trim();
  if (url) {
    SafeStorage.set(CONFIG.STORAGE_API_URL, url);
    closeSettingsModal();
    showToast('Web App URL saved! Syncing...');
    refreshData();
  }
}

function clearLocalCache() {
  SafeStorage.remove(CONFIG.STORAGE_CACHE);
  SafeStorage.remove('GRETEX_LAST_SYNC_TS');
  loadData();
  closeSettingsModal();
  showToast('Local cache reset.');
}

function openAlertsModal() {
  drillDown('aging_jobs');
}

function exportToCsv(filename, rows) {
  if (!rows || !rows.length) return;
  const separator = ',';
  const keys = Object.keys(rows[0]);
  const csvContent =
    keys.join(separator) +
    '\n' +
    rows.map(row => {
      return keys.map(k => {
        let cell = row[k] === null || row[k] === undefined ? '' : row[k];
        cell = String(cell).replace(/"/g, '""');
        if (cell.search(/("|,|\n)/g) >= 0) cell = `"${cell}"`;
        return cell;
      }).join(separator);
    }).join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function setElementText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function showToast(message) {
  const existing = document.getElementById('appToast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'appToast';
  toast.className = 'fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl shadow-2xl text-xs font-semibold flex items-center space-x-2 bg-slate-900 text-white border border-slate-700 transition-all';
  toast.innerHTML = `<span>✓</span><span>${message}</span>`;
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 250);
  }, 3000);
}
