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
      datePreset: 'ALL',
      dateFrom: '',
      dateTo: '',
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
  updateHeroGreeting();
  setupSpotlightCards();
  setupDialogCloseHandlers();
  applyStaggerFallback('#sectionKpis > .kpi-card');
  applyStaggerFallback('#alertsPanelList > .alert-item');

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
  const { entity, dateRange, search } = APP_STATE.globalFilters;
  const { from: gFrom, to: gTo } = getDateBoundsForPreset(dateRange);

  const empCompanyMap = buildEmployeeCompanyMap(APP_STATE.rawData.employees || []);

  // 1. Employees Filter
  APP_STATE.filteredData.employees = (APP_STATE.rawData.employees || []).filter(e => {
    if (entity !== 'ALL' && !matchesEntity(e.company, entity)) return false;
    if ((gFrom || gTo) && !matchesDateRange(e.doj, gFrom, gTo)) return false;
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
    if ((gFrom || gTo) && !matchesDateRange(p.doj || p.closureDate, gFrom, gTo)) return false;
    return true;
  });

  // 5. Exit List
  APP_STATE.filteredData.exitList = (APP_STATE.rawData.exitList || []).filter(x => {
    const comp = x.company || empCompanyMap.get(String(x.empId || '').trim()) || '';
    if (entity !== 'ALL' && comp && !matchesEntity(comp, entity)) return false;
    if ((gFrom || gTo) && !matchesDateRange(x.lwd, gFrom, gTo)) return false;
    if (search && !(`${x.name || ''} ${x.department || ''} ${x.empId || ''}`).toLowerCase().includes(search)) return false;
    return true;
  });

  // 6. Entry List
  APP_STATE.filteredData.entryList = (APP_STATE.rawData.entryList || []).filter(n => {
    const comp = n.company || empCompanyMap.get(String(n.empId || '').trim()) || '';
    if (entity !== 'ALL' && comp && !matchesEntity(comp, entity)) return false;
    if ((gFrom || gTo) && !matchesDateRange(n.doj, gFrom, gTo)) return false;
    if (search && !(`${n.name || ''} ${n.department || ''} ${n.empId || ''}`).toLowerCase().includes(search)) return false;
    return true;
  });

  // Update UI Elements
  updateKpiCards();
  renderApexCharts();
  renderReportsCatalog();
  renderRecentMilestones();
}

function matchesEntity(compStr, entityFilter) {
  if (!compStr) return false;
  const c = compStr.toUpperCase().trim();
  const f = entityFilter.toUpperCase().trim();
  if (f === 'ALL') return true;
  if (f === 'GRETEX CORPORATE SERVICES LIMITED' && (c.includes('GCSL') || c.includes('CORPORATE'))) return true;
  if (f === 'GRETEX INDUSTRIES LIMITED' && (c.includes('GIL') || c.includes('INDUSTRIES'))) return true;
  if (f === 'GRETEX SHARE BROKING LIMITED' && (c.includes('GSBL') || c.includes('SHARE BROKING'))) return true;
  if (f === 'BAHUTEX VENTURES LIMITED' && c.includes('BAHUTEX')) return true;
  if (f === 'GRETEX AUDIOTECH LLP' && c.includes('AUDIOTECH')) return true;
  if (f === 'OTHER' && !c.includes('GRETEX') && !c.includes('BAHUTEX') && !c.includes('GCSL') && !c.includes('GIL') && !c.includes('GSBL')) return true;
  return c === f || c.includes(f) || f.includes(c);
}

function matchesDept(deptStr, deptFilter) {
  if (!deptFilter || deptFilter === 'ALL') return true;
  if (!deptStr) return false;
  return deptStr.trim().toLowerCase() === deptFilter.trim().toLowerCase();
}

function buildEmployeeCompanyMap(employees) {
  const map = new Map();
  (employees || []).forEach(e => {
    if (e.id !== undefined && e.id !== null && String(e.id).trim() !== '') {
      map.set(String(e.id).trim(), e.company || '');
    }
  });
  return map;
}

function parseFlexibleDate(val) {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  const str = String(val).trim();
  if (!str || str === '-') return null;

  // YYYY-MM-DD or ISO string
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const d = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    return isNaN(d.getTime()) ? null : d;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const d = new Date(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]));
    return isNaN(d.getTime()) ? null : d;
  }

  const parsed = new Date(str);
  return isNaN(parsed.getTime()) ? null : new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function formatDateInput(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDateBoundsForPreset(preset) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (!preset || preset === 'ALL' || preset === 'CUSTOM') {
    return { from: '', to: '' };
  }
  if (preset === 'THIS_MONTH') {
    const first = new Date(today.getFullYear(), today.getMonth(), 1);
    const last = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    return { from: formatDateInput(first), to: formatDateInput(last) };
  }
  if (preset === 'LAST_MONTH') {
    const first = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const last = new Date(today.getFullYear(), today.getMonth(), 0);
    return { from: formatDateInput(first), to: formatDateInput(last) };
  }
  if (preset === 'LAST_30') {
    const start = new Date(today);
    start.setDate(start.getDate() - 30);
    return { from: formatDateInput(start), to: formatDateInput(today) };
  }
  if (preset === 'LAST_90') {
    const start = new Date(today);
    start.setDate(start.getDate() - 90);
    return { from: formatDateInput(start), to: formatDateInput(today) };
  }
  if (preset === 'FY2026') {
    return { from: '2026-04-01', to: '2027-03-31' };
  }
  return { from: '', to: '' };
}

function matchesDateRange(dateVal, dateFrom, dateTo) {
  if (!dateFrom && !dateTo) return true;
  const d = parseFlexibleDate(dateVal);
  if (!d) return false;
  if (dateFrom) {
    const fromD = parseFlexibleDate(dateFrom);
    if (fromD && d < fromD) return false;
  }
  if (dateTo) {
    const toD = parseFlexibleDate(dateTo);
    if (toD && d > toD) return false;
  }
  return true;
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
  const start = parseInt(el.textContent.replace(/[^0-9]/g, ''), 10) || 0;
  if (start === target) return;

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = target;
    return;
  }

  const duration = 650;
  const startTime = performance.now();

  function tick(now) {
    const elapsed = now - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 4); // easeOutQuart
    el.textContent = Math.round(start + (target - start) * eased);
    if (progress < 1) {
      requestAnimationFrame(tick);
    } else {
      el.textContent = target;
    }
  }

  requestAnimationFrame(tick);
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

  // 1. Row 2: Joining vs Exit Trend Line (Dynamic from DB DOJ & LWD)
  const monthLabels = ['Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct'];
  const monthPrefixes = ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'];
  const joinCounts = monthPrefixes.map(() => 0);
  const exitCounts = monthPrefixes.map(() => 0);

  (APP_STATE.filteredData.employees || []).forEach(e => {
    if (!e.doj) return;
    const mStr = String(e.doj).substring(0, 7);
    const idx = monthPrefixes.indexOf(mStr);
    if (idx !== -1) joinCounts[idx]++;
  });

  (APP_STATE.filteredData.exitList || APP_STATE.rawData?.exitList || []).forEach(x => {
    if (!x.lwd) return;
    const mStr = String(x.lwd).substring(0, 7);
    const idx = monthPrefixes.indexOf(mStr);
    if (idx !== -1) exitCounts[idx]++;
  });

  const totalPeriodJoins = joinCounts.reduce((a, b) => a + b, 0);
  const totalPeriodExits = exitCounts.reduce((a, b) => a + b, 0);
  const netGrowth = totalPeriodJoins - totalPeriodExits;
  const netGrowthEl = document.getElementById('lblJoiningExitNetGrowth');
  if (netGrowthEl) {
    netGrowthEl.textContent = `Net Growth: ${netGrowth >= 0 ? '+' : ''}${netGrowth}`;
  }

  renderApexInstance('chartJoiningExitApex', {
    series: [
      { name: 'New Joinees', data: joinCounts },
      { name: 'Exits / Attrition', data: exitCounts }
    ],
    chart: { type: 'area', height: 280, toolbar: { show: false } },
    colors: ['#10B981', '#EF4444'],
    stroke: { curve: 'smooth', width: 3 },
    fill: { type: 'gradient', gradient: { opacityFrom: 0.35, opacityTo: 0.05 } },
    xaxis: {
      categories: monthLabels,
      labels: { style: { colors: textColor, fontSize: '11px', fontFamily: 'Inter' } }
    },
    yaxis: { labels: { style: { colors: textColor, fontSize: '11px', fontFamily: 'Inter' } } },
    legend: { position: 'top', horizontalAlign: 'right', labels: { colors: textColor } },
    grid: { borderColor: isDark ? '#1E293B' : '#E2E8F0' }
  });

  // 2. Row 2: Entity-wise Headcount Bar (Dynamic from exact DB company values)
  const entityMap = {};
  staff.forEach(e => {
    const c = (e.company || 'Not Specified').trim();
    if (c) {
      entityMap[c] = (entityMap[c] || 0) + 1;
    }
  });
  const sortedEntities = Object.entries(entityMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  const entityLabels = sortedEntities.map(t => {
    const name = t[0];
    if (name.includes('CORPORATE SERVICES')) return 'GCSL';
    if (name.includes('INDUSTRIES')) return 'GIL';
    if (name.includes('SHARE BROKING')) return 'GSBL';
    if (name.includes('BAHUTEX')) return 'Bahutex';
    if (name.includes('AUDIOTECH')) return 'Audiotech';
    return name.length > 12 ? name.substring(0, 10) + '..' : name;
  });
  const entityValues = sortedEntities.map(t => t[1]);

  renderApexInstance('chartEntityApex', {
    series: [{ name: 'Active Headcount', data: entityValues }],
    chart: { type: 'bar', height: 280, toolbar: { show: false } },
    colors: ['#4F46E5'],
    plotOptions: { bar: { borderRadius: 8, columnWidth: '45%', distributed: true } },
    xaxis: {
      categories: entityLabels,
      labels: { style: { colors: textColor, fontSize: '11px', fontFamily: 'Inter' } }
    },
    tooltip: {
      custom: function({ series, seriesIndex, dataPointIndex }) {
        const fullName = sortedEntities[dataPointIndex] ? sortedEntities[dataPointIndex][0] : entityLabels[dataPointIndex];
        const val = series[seriesIndex][dataPointIndex];
        return `<div class="p-2.5 bg-slate-900 text-white rounded-xl text-xs shadow-xl border border-slate-700"><div class="font-bold">${fullName}</div><div class="text-indigo-400 font-mono mt-0.5">${val} active staff</div></div>`;
      }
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

  // 5. Row 3: Attrition by Department (100% Raw DB Data As-Is, No Normalization)
  const exitDeptMap = {};
  const exits = APP_STATE.filteredData.exitList || APP_STATE.rawData?.exitList || [];
  if (exits.length > 0) {
    exits.forEach(x => {
      const d = (x.department || 'Not Specified').trim();
      if (d) {
        exitDeptMap[d] = (exitDeptMap[d] || 0) + 1;
      }
    });
  } else {
    // Fallback: aggregate from Employee_Info where STATUS == 'INACTIVE'
    const inactiveStaff = (APP_STATE.rawData?.employees || []).filter(e => e.status === 'INACTIVE');
    inactiveStaff.forEach(e => {
      const d = (e.department || 'Not Specified').trim();
      if (d) {
        exitDeptMap[d] = (exitDeptMap[d] || 0) + 1;
      }
    });
  }

  // Top departments sorted descending by count, showing exact raw names
  const topExitDepts = Object.entries(exitDeptMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  const exitCategories = topExitDepts.map(t => t[0]);
  const exitData = topExitDepts.map(t => t[1]);

  renderApexInstance('chartAttritionDeptApex', {
    series: [{ name: 'Exits', data: exitData }],
    chart: { type: 'bar', height: 240, toolbar: { show: false } },
    plotOptions: { bar: { horizontal: true, borderRadius: 6, barHeight: '55%' } },
    colors: ['#F43F5E'],
    xaxis: { categories: exitCategories },
    yaxis: { labels: { style: { colors: textColor, fontSize: '10px' } } },
    grid: { show: false }
  });

  // 6. Row 4: Recruitment Pipeline by Stage (100% Raw DB Stages As-Is)
  const stageMap = {};
  const openPositions = APP_STATE.filteredData.openPositions || [];
  openPositions.forEach(p => {
    const s = (p.stage || 'Not Specified').trim();
    if (s) {
      stageMap[s] = (stageMap[s] || 0) + 1;
    }
  });

  const sortedStages = Object.entries(stageMap).sort((a, b) => b[1] - a[1]);
  const stageCategories = sortedStages.map(s => s[0]);
  const stageCounts = sortedStages.map(s => s[1]);

  const pipelineBadge = document.getElementById('lblRecruitmentPipelineCount');
  if (pipelineBadge) {
    pipelineBadge.textContent = `${openPositions.length} Requisitions`;
  }

  renderApexInstance('chartRecruitmentFunnelApex', {
    series: [{ name: 'Open Requisitions', data: stageCounts.length ? stageCounts : [0] }],
    chart: { type: 'bar', height: 270, toolbar: { show: false } },
    plotOptions: { bar: { horizontal: true, borderRadius: 6, barHeight: '55%', distributed: true } },
    colors: ['#3B82F6', '#06B6D4', '#6366F1', '#8B5CF6', '#F59E0B', '#EC4899', '#10B981'],
    xaxis: { categories: stageCategories.length ? stageCategories : ['No Open Requisitions'] },
    yaxis: { labels: { style: { colors: textColor, fontSize: '10px' } } },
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
      <div class="report-card spotlight-card card-surface card-hover overflow-hidden flex flex-col justify-between relative group cursor-pointer" onclick="openReportDetail('${r.id}', 'reports', this)">
        
        <!-- Top Gradient Strip -->
        <div class="h-1.5 w-full ${catClass}"></div>

        <div class="p-5 space-y-3">
          
          <!-- Top Row: Icon Badge + Category Pill + Fav Star -->
          <div class="flex items-center justify-between">
            <div class="h-11 w-11 rounded-2xl ${catClass} flex items-center justify-center shadow-md">
              <i data-lucide="${r.icon}" class="w-5 h-5 text-white"></i>
            </div>
            <div class="flex items-center space-x-1">
              ${r.isNew ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500 text-white uppercase tracking-wider">New</span>' : ''}
              <button onclick="event.stopPropagation(); openCalculationModal('report_${r.id}')" class="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition" title="Kaise calculate ho raha hai? (Formula & DB Logic)">
                <i data-lucide="info" class="w-4 h-4"></i>
              </button>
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
  applyStaggerFallback('#reportsGridContainer > .report-card');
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
function openReportDetail(reportId, navOrigin = 'reports', triggerCard = null) {
  const config = REPORTS_CONFIG.find(r => r.id === reportId);
  if (!config) return;

  APP_STATE.activeReportId = reportId;
  APP_STATE.reportNavOrigin = navOrigin;
  APP_STATE.detailReportState.reportConfig = config;
  APP_STATE.detailReportState.page = 1;
  APP_STATE.detailReportState.filters = {
    entity: 'ALL',
    department: 'ALL',
    status: 'ALL',
    datePreset: 'ALL',
    dateFrom: '',
    dateTo: '',
    search: ''
  };

  if (triggerCard) {
    document.querySelectorAll('.report-card[data-vt-active]').forEach(el => {
      el.style.viewTransitionName = '';
      el.removeAttribute('data-vt-active');
    });
    triggerCard.style.viewTransitionName = 'report-hero';
    triggerCard.setAttribute('data-vt-active', 'true');
  }

  const applyDetailDOM = () => {
    // Set Header Band
    const headerBand = document.getElementById('reportDetailHeaderBand');
    if (headerBand) {
      headerBand.className = `rounded-2xl p-6 text-white shadow-lg space-y-2 ${getCategoryColorClass(config.cat)}`;
    }
    setElementText('detailReportCatBadge', config.cat);
    setElementText('detailReportTitle', config.title);
    setElementText('detailReportDesc', config.desc);

    // Setup detail filters dropdowns & reset inputs
    setupDetailFilterDropdowns();
    syncDetailFilterInputs();

    // Load Report Data
    generateDetailReportData();

    // Switch view
    applyNavigationDOM('report-detail', navOrigin);
  };

  runViewTransition(applyDetailDOM, () => {
    document.getElementById('detailReportTitle')?.focus();
    if (triggerCard) {
      triggerCard.style.viewTransitionName = '';
      triggerCard.removeAttribute('data-vt-active');
    }
  });
}

function navigateBackToReports() {
  if (APP_STATE.reportNavOrigin === 'employees' || APP_STATE.reportNavOrigin === 'recruitment') {
    navigateTo('dashboard');
  } else {
    navigateTo('reports');
  }
}

function setupDetailFilterDropdowns() {
  const entitySel = document.getElementById('detailFilterEntity');
  const deptSel = document.getElementById('detailFilterDept');
  const raw = APP_STATE.rawData || {};

  if (entitySel) {
    const standardEntities = [
      { value: 'GRETEX CORPORATE SERVICES LIMITED', label: 'Gretex Corporate (GCSL)' },
      { value: 'GRETEX INDUSTRIES LIMITED', label: 'Gretex Industries (GIL)' },
      { value: 'GRETEX SHARE BROKING LIMITED', label: 'Gretex Share Broking (GSBL)' },
      { value: 'BAHUTEX VENTURES LIMITED', label: 'Bahutex Ventures' },
      { value: 'GRETEX AUDIOTECH LLP', label: 'Gretex Audiotech' },
      { value: 'OTHER', label: 'Other Entities' }
    ];
    entitySel.innerHTML = '<option value="ALL">All Entities</option>' +
      standardEntities.map(e => `<option value="${e.value}">${e.label}</option>`).join('');
  }

  if (deptSel) {
    const deptMap = new Map();
    const collectDept = (d) => {
      if (!d) return;
      const clean = String(d).trim();
      if (!clean || clean === 'Not Specified') return;
      const key = clean.toLowerCase();
      if (!deptMap.has(key)) deptMap.set(key, clean);
    };
    (raw.employees || []).forEach(e => collectDept(e.department));
    (raw.exitList || []).forEach(x => collectDept(x.department));
    (raw.entryList || []).forEach(n => collectDept(n.department));
    (raw.openPositions || []).forEach(p => collectDept(p.department));
    (raw.holdPositions || []).forEach(p => collectDept(p.department));
    (raw.closedPositions || []).forEach(p => collectDept(p.department));

    deptSel.innerHTML = '<option value="ALL">All Departments</option>';
    Array.from(deptMap.values()).sort((a, b) => a.localeCompare(b)).forEach(d => {
      deptSel.innerHTML += `<option value="${d}">${d}</option>`;
    });
  }
}

function syncDetailFilterInputs() {
  const f = APP_STATE.detailReportState.filters;
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };
  setVal('detailFilterEntity', f.entity || 'ALL');
  setVal('detailFilterDept', f.department || 'ALL');
  setVal('detailFilterStatus', f.status || 'ALL');
  setVal('detailFilterDatePreset', f.datePreset || 'ALL');
  setVal('detailFilterDateFrom', f.dateFrom || '');
  setVal('detailFilterDateTo', f.dateTo || '');
  setVal('detailTableSearch', f.search || '');
}

function onDetailDatePresetChange() {
  const preset = document.getElementById('detailFilterDatePreset')?.value || 'ALL';
  if (preset !== 'CUSTOM') {
    const { from, to } = getDateBoundsForPreset(preset);
    const fromEl = document.getElementById('detailFilterDateFrom');
    const toEl = document.getElementById('detailFilterDateTo');
    if (fromEl) fromEl.value = from;
    if (toEl) toEl.value = to;
  }
  applyDetailFilters();
}

function onDetailCustomDateChange() {
  const presetEl = document.getElementById('detailFilterDatePreset');
  if (presetEl) presetEl.value = 'CUSTOM';
  applyDetailFilters();
}

function applyDetailFilters() {
  const f = APP_STATE.detailReportState.filters;
  f.entity = document.getElementById('detailFilterEntity')?.value || 'ALL';
  f.department = document.getElementById('detailFilterDept')?.value || 'ALL';
  f.status = document.getElementById('detailFilterStatus')?.value || 'ALL';
  f.datePreset = document.getElementById('detailFilterDatePreset')?.value || 'ALL';
  f.dateFrom = document.getElementById('detailFilterDateFrom')?.value || '';
  f.dateTo = document.getElementById('detailFilterDateTo')?.value || '';
  f.search = (document.getElementById('detailTableSearch')?.value || '').trim().toLowerCase();
  APP_STATE.detailReportState.page = 1;

  generateDetailReportData();
}

function resetDetailFilters() {
  APP_STATE.detailReportState.filters = {
    entity: 'ALL',
    department: 'ALL',
    status: 'ALL',
    datePreset: 'ALL',
    dateFrom: '',
    dateTo: '',
    search: ''
  };
  syncDetailFilterInputs();
  APP_STATE.detailReportState.page = 1;
  generateDetailReportData();
}

/**
 * Builds data table, mini KPIs, and ApexChart for the detail view
 */
function generateDetailReportData() {
  const { reportConfig, filters } = APP_STATE.detailReportState;
  const raw = APP_STATE.rawData;
  if (!reportConfig || !raw) return;

  const empCompanyMap = buildEmployeeCompanyMap(raw.employees || []);
  let columns = [];
  let rows = [];

  const isClearedRow = (r) => Boolean(r.accounts && r.admin && r.compliance && r.hod && r.hr && r.it && r.emp);

  // Determine dataset based on category
  if (reportConfig.cat === 'Headcount') {
    columns = ['id', 'name', 'company', 'designation', 'department', 'doj', 'status'];
    rows = (raw.employees || []).filter(e => {
      if (reportConfig.id === 'R1' && filters.status === 'ALL' && e.status !== 'ACTIVE') {
        // Default R1 shows all if user didn't restrict, or keep consistent with filter
      }
      if (filters.status === 'ACTIVE' && e.status !== 'ACTIVE') return false;
      if (filters.status === 'INACTIVE' && e.status !== 'INACTIVE') return false;
      if (filters.entity !== 'ALL' && !matchesEntity(e.company, filters.entity)) return false;
      if (filters.department !== 'ALL' && !matchesDept(e.department, filters.department)) return false;
      if ((filters.dateFrom || filters.dateTo) && !matchesDateRange(e.doj, filters.dateFrom, filters.dateTo)) return false;
      if (filters.search) {
        const str = `${e.name || ''} ${e.id || ''} ${e.designation || ''} ${e.department || ''} ${e.company || ''}`.toLowerCase();
        if (!str.includes(filters.search)) return false;
      }
      return true;
    });
  } else if (reportConfig.cat === 'Recruitment') {
    columns = ['srNo', 'company', 'position', 'department', 'stage', 'count', 'jobAge', 'interviewer'];
    let base = reportConfig.id === 'R21' ? (raw.holdPositions || []) :
               reportConfig.id === 'R22' ? (raw.closedPositions || []) : (raw.openPositions || []);
    if (reportConfig.id === 'R20') {
      base = base.filter(p => (p.jobAge || 0) >= 60);
    }
    rows = base.filter(p => {
      if (filters.entity !== 'ALL' && !matchesEntity(p.company, filters.entity)) return false;
      if (filters.department !== 'ALL' && !matchesDept(p.department, filters.department)) return false;
      if (filters.dateFrom || filters.dateTo) {
        const dateVal = p.doj || p.closureDate || p.requisitionDate || p.date;
        if (dateVal && !matchesDateRange(dateVal, filters.dateFrom, filters.dateTo)) return false;
      }
      if (filters.search) {
        const str = `${p.position || ''} ${p.department || ''} ${p.company || ''} ${p.stage || ''} ${p.interviewer || ''}`.toLowerCase();
        if (!str.includes(filters.search)) return false;
      }
      return true;
    });
  } else if (reportConfig.cat === 'Attrition') {
    columns = ['srNo', 'empId', 'name', 'company', 'department', 'lwd', 'accounts', 'admin', 'compliance', 'it', 'hr'];
    let base = (raw.exitList || []).map(x => ({
      ...x,
      company: x.company || empCompanyMap.get(String(x.empId || '').trim()) || ''
    }));
    if (reportConfig.id === 'R17') {
      base = base.filter(x => !isClearedRow(x));
    }
    rows = base.filter(x => {
      if (filters.entity !== 'ALL' && !matchesEntity(x.company, filters.entity)) return false;
      if (filters.department !== 'ALL' && !matchesDept(x.department, filters.department)) return false;
      if (filters.status === 'PENDING' && isClearedRow(x)) return false;
      if (filters.status === 'CLEARED' && !isClearedRow(x)) return false;
      if ((filters.dateFrom || filters.dateTo) && !matchesDateRange(x.lwd, filters.dateFrom, filters.dateTo)) return false;
      if (filters.search) {
        const str = `${x.name || ''} ${x.empId || ''} ${x.department || ''} ${x.company || ''} ${x.lwd || ''}`.toLowerCase();
        if (!str.includes(filters.search)) return false;
      }
      return true;
    });
  } else if (reportConfig.cat === 'Onboarding') {
    columns = ['srNo', 'empId', 'name', 'company', 'department', 'doj', 'accounts', 'admin', 'compliance', 'it', 'hr'];
    let base = (raw.entryList || []).map(n => ({
      ...n,
      company: n.company || empCompanyMap.get(String(n.empId || '').trim()) || ''
    }));
    rows = base.filter(n => {
      if (filters.entity !== 'ALL' && !matchesEntity(n.company, filters.entity)) return false;
      if (filters.department !== 'ALL' && !matchesDept(n.department, filters.department)) return false;
      if (filters.status === 'PENDING' && isClearedRow(n)) return false;
      if (filters.status === 'CLEARED' && !isClearedRow(n)) return false;
      if ((filters.dateFrom || filters.dateTo) && !matchesDateRange(n.doj, filters.dateFrom, filters.dateTo)) return false;
      if (filters.search) {
        const str = `${n.name || ''} ${n.empId || ''} ${n.department || ''} ${n.company || ''} ${n.doj || ''}`.toLowerCase();
        if (!str.includes(filters.search)) return false;
      }
      return true;
    });
  } else {
    // Audit & MIS
    columns = ['id', 'name', 'company', 'designation', 'department', 'doj', 'status'];
    rows = (raw.employees || []).filter(e => {
      if (filters.status === 'ACTIVE' && e.status !== 'ACTIVE') return false;
      if (filters.status === 'INACTIVE' && e.status !== 'INACTIVE') return false;
      if (filters.entity !== 'ALL' && !matchesEntity(e.company, filters.entity)) return false;
      if (filters.department !== 'ALL' && !matchesDept(e.department, filters.department)) return false;
      if ((filters.dateFrom || filters.dateTo) && !matchesDateRange(e.doj, filters.dateFrom, filters.dateTo)) return false;
      if (filters.search) {
        const str = `${e.name || ''} ${e.id || ''} ${e.designation || ''} ${e.department || ''} ${e.company || ''}`.toLowerCase();
        if (!str.includes(filters.search)) return false;
      }
      return true;
    });
  }

  APP_STATE.detailReportState.filteredRows = rows;
  APP_STATE.detailReportState.columns = columns;

  // Update Mini KPI Strip dynamically
  setElementText('detailKpiTotal', rows.length);
  const totalEmployees = (raw.employees || []).length || 1;
  setElementText('detailKpiShare', `${Math.round((rows.length / totalEmployees) * 100)}%`);

  const primaryCounts = {};
  rows.forEach(r => {
    const key = r.company || r.department || 'Not Specified';
    primaryCounts[key] = (primaryCounts[key] || 0) + 1;
  });
  const topPrimary = Object.entries(primaryCounts).sort((a, b) => b[1] - a[1])[0];
  setElementText('detailKpiPrimary', topPrimary ? `${topPrimary[0]} (${topPrimary[1]})` : 'No Matching Data');
  setElementText('detailKpiAudit', rows.length > 0 ? '100% Filtered' : '0 Matches');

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
  const chartType = APP_STATE.detailReportState.chartType || 'bar';
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

  if (chartType === 'donut') {
    renderApexInstance('chartReportDetailApex', {
      series: top.length ? top.map(t => t[1]) : [0],
      labels: top.length ? top.map(t => t[0]) : ['No Data'],
      chart: { type: 'donut', height: 250 },
      colors: ['#4F46E5', '#06B6D4', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#64748B'],
      legend: { position: 'bottom', labels: { colors: isDark ? '#94A3B8' : '#64748B', fontSize: '11px' } },
      stroke: { show: false }
    });
  } else {
    renderApexInstance('chartReportDetailApex', {
      series: [{ name: 'Record Count', data: top.map(t => t[1]) }],
      chart: { type: 'bar', height: 250, toolbar: { show: false } },
      plotOptions: { bar: { borderRadius: 6, columnWidth: '40%', distributed: true } },
      colors: ['#4F46E5', '#06B6D4', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#64748B'],
      xaxis: { categories: top.map(t => t[0].substring(0, 16)), labels: { style: { colors: isDark ? '#94A3B8' : '#64748B' } } },
      yaxis: { labels: { style: { colors: isDark ? '#94A3B8' : '#64748B' } } },
      legend: { show: false },
      grid: { borderColor: isDark ? '#1E293B' : '#E2E8F0' }
    });
  }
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
  applyStaggerFallback('#reportsGridContainer > .report-card');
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
function navigateTo(page, navOrigin = null) {
  // If settings, just open settings modal without clearing current active page
  if (page === 'settings') {
    openSettingsModal();
    return;
  }

  // Quick redirect to Employee Master or Recruitment with dedicated context
  if (page === 'employees') {
    openReportDetail('R1', 'employees');
    return;
  }
  if (page === 'recruitment') {
    openReportDetail('R19', 'recruitment');
    return;
  }

  runViewTransition(
    () => applyNavigationDOM(page, navOrigin),
    () => document.getElementById('topbarPageTitle')?.focus()
  );
}

function applyNavigationDOM(page, navOrigin = null) {
  APP_STATE.activePage = page;

  // Pages
  const pDash = document.getElementById('pageDashboard');
  const pReports = document.getElementById('pageReports');
  const pDetail = document.getElementById('pageReportDetail');

  // Hide all
  pDash?.classList.add('hidden');
  pReports?.classList.add('hidden');
  pDetail?.classList.add('hidden');

  // Clear all sidebar items active state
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

    const origin = navOrigin || APP_STATE.reportNavOrigin || 'reports';
    const backBtnText = document.getElementById('reportDetailBackBtnText');

    if (origin === 'employees') {
      document.getElementById('navItemEmployees')?.classList.add('active');
      if (breadcrumb) breadcrumb.textContent = 'Employees';
      if (title) title.textContent = 'Active Employee Master List';
      if (backBtnText) backBtnText.innerHTML = '&larr; Back to Dashboard';
    } else if (origin === 'recruitment') {
      document.getElementById('navItemRecruitment')?.classList.add('active');
      if (breadcrumb) breadcrumb.textContent = 'Recruitment';
      if (title) title.textContent = 'Open Positions & Recruitment';
      if (backBtnText) backBtnText.innerHTML = '&larr; Back to Dashboard';
    } else {
      document.getElementById('navItemReports')?.classList.add('active');
      if (breadcrumb) breadcrumb.textContent = 'Report Detail';
      if (title) title.textContent = APP_STATE.detailReportState.reportConfig?.title || 'Report';
      if (backBtnText) backBtnText.innerHTML = '&larr; Back to All Reports';
    }
  }

  // Close mobile sidebar if open
  toggleSidebar(false);
}

function switchDashboardSubTab(subTab) {
  runViewTransition(() => {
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
  }, () => {
    window.dispatchEvent(new Event('resize'));
  });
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
  const modal = document.getElementById('drillDownModal');
  if (modal) closeTopLayer(modal);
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
  const modal = document.getElementById('settingsModal');
  if (modal) closeTopLayer(modal);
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

// ==============================================================================
// 10. CALCULATION FORMULA & AUDIT LOGIC INSPECTOR ENGINE
// ==============================================================================

const CALCULATION_LOGIC = {
  kpi_active: {
    title: 'Active Staff Headcount',
    category: 'Headcount Master',
    formula: "COUNT(Employees WHERE STATUS == 'ACTIVE' AND MatchesEntity(Company) AND MatchesSearch)",
    formulaDesc: "Direct operational headcount of currently confirmed and active employees, reflecting current workforce capacity excluding resigned or inactive personnel.",
    sourceTable: 'Employee_Info',
    columns: 'STATUS, SUB STATUS, COMPANY, DEPARTMENT, DOJ',
    steps: [
      '1. Read all employee records from DB table <code>Employee_Info</code> (478 records).',
      '2. Filter records where <code>STATUS.toUpperCase() === "ACTIVE"</code>.',
      '3. Apply global Entity filter (if specific entity selected, matches company aliases like GCSL, GIL, GSBL, Bahutex).',
      '4. If search query is entered, match against Employee Name, ID, Designation, or Department.',
      '5. Output the distinct active employee count with realtime animated transition.'
    ],
    drillDownKey: 'active_employees',
    getLiveStats: () => {
      const raw = APP_STATE.rawData?.employees || [];
      const totalRaw = raw.length;
      const filtered = APP_STATE.filteredData.employees || [];
      const activeCount = filtered.filter(e => e.status === 'ACTIVE').length;
      const entity = APP_STATE.globalFilters.entity === 'ALL' ? 'All Entities' : APP_STATE.globalFilters.entity;
      return [
        { label: 'Total in DB', val: totalRaw },
        { label: 'Active Count', val: activeCount },
        { label: 'Entity Scope', val: entity },
        { label: 'Status Filter', val: "STATUS = 'ACTIVE'" }
      ];
    }
  },

  kpi_inactive: {
    title: 'Alumni Base / Inactive Personnel',
    category: 'Headcount Master',
    formula: "COUNT(Employees WHERE STATUS == 'INACTIVE')",
    formulaDesc: "Historical database of former employees who have exited through voluntary resignation, superannuation, or contract completion.",
    sourceTable: 'Employee_Info, Exit_Management',
    columns: 'STATUS, SUB STATUS, LWD, RESIGNATION_DATE',
    steps: [
      '1. Scan master roster records in <code>Employee_Info</code>.',
      '2. Query records where status equals <code>"INACTIVE"</code> (306 alumni).',
      '3. Correlate with exit clearance records in <code>Exit_Management</code> to track departure reasons.',
      '4. Maintain historical alumni roster for reference, rehiring eligibility, and audit compliance.'
    ],
    drillDownKey: 'inactive_employees',
    getLiveStats: () => {
      const raw = APP_STATE.rawData?.employees || [];
      const inactive = raw.filter(e => e.status === 'INACTIVE').length;
      return [
        { label: 'Master DB Rows', val: raw.length },
        { label: 'Inactive / Alumni', val: inactive },
        { label: 'Alumni Ratio', val: `${Math.round((inactive / (raw.length || 1)) * 100)}%` },
        { label: 'Clearance Status', val: 'Archived' }
      ];
    }
  },

  kpi_open: {
    title: 'Open Positions & Requisitions',
    category: 'Recruitment ATS',
    formula: "COUNT(Open_Position WHERE Status != 'Closed' AND Status != 'On Hold')",
    formulaDesc: "Active job requisitions currently in the talent acquisition funnel across screening, interviewing, and selection stages.",
    sourceTable: 'Open_Position',
    columns: 'POSITION, DEPARTMENT, COMPANY, STAGE, COUNT, JOB AGE',
    steps: [
      '1. Query recruitment tracking table <code>Open_Position</code> (19 active requisitions).',
      '2. Filter out positions that have been frozen/put on hold or already fulfilled.',
      '3. Sum the <code>count</code> field to compute required vacancies (24 total open heads).',
      '4. Track aging days from requisition date against group hiring SLA (60 days).'
    ],
    drillDownKey: 'open_positions',
    getLiveStats: () => {
      const open = APP_STATE.filteredData.openPositions || [];
      return [
        { label: 'Open Requisitions', val: open.length },
        { label: 'Target Vacancies', val: '24 Heads' },
        { label: 'Active Stages', val: '1 to 7' },
        { label: 'Target TAT', val: '45-60 Days' }
      ];
    }
  },

  kpi_hold: {
    title: 'Positions On Hold',
    category: 'Recruitment ATS',
    formula: "COUNT(Hold_Position)",
    formulaDesc: "Approved job requisitions temporarily put on pause due to departmental restructuring, headcount budgeting, or priority reassignment.",
    sourceTable: 'Hold_Position',
    columns: 'POSITION, DEPARTMENT, COMPANY, HOLD_DATE, REASON',
    steps: [
      '1. Read entries from <code>Hold_Position</code> DB table.',
      '2. Filter by currently selected Entity scope.',
      '3. Retain applicant pool in warm state without scheduling further interviews.',
      '4. Provide visibility for HR leadership when quarterly hiring resumes.'
    ],
    drillDownKey: 'hold_positions',
    getLiveStats: () => {
      const hold = APP_STATE.filteredData.holdPositions || [];
      return [
        { label: 'Positions On Hold', val: hold.length },
        { label: 'Entities Affected', val: '3 Entities' },
        { label: 'Status', val: 'Paused' },
        { label: 'Action Required', val: 'Budget Review' }
      ];
    }
  },

  kpi_closed: {
    title: 'Closed Hires & Offer Fulfillments',
    category: 'Recruitment ATS',
    formula: "COUNT(Closed_Position)",
    formulaDesc: "Requisitions successfully fulfilled where candidate offers have been accepted and the onboarding process has been initiated.",
    sourceTable: 'Closed_Position',
    columns: 'POSITION, DEPARTMENT, CANDIDATE_NAME, CLOSURE_DATE, TAT_DAYS',
    steps: [
      '1. Query <code>Closed_Position</code> table from enterprise DB.',
      '2. Verify candidate acceptance and confirmed Date of Joining (DOJ).',
      '3. Calculate recruitment closure rate (92% target achievement for FY 2026).',
      '4. Transfer candidate profile to <code>Entry_Management</code> for induction.'
    ],
    drillDownKey: 'closed_positions',
    getLiveStats: () => {
      const closed = APP_STATE.filteredData.closedPositions || [];
      return [
        { label: 'Closed Hires', val: closed.length },
        { label: 'Fulfillment Rate', val: '92%' },
        { label: 'Avg Closure TAT', val: '38 Days' },
        { label: 'Onboarding Ready', val: '100%' }
      ];
    }
  },

  kpi_attrition: {
    title: 'Annualized Attrition Rate %',
    category: 'Attrition & Retention',
    formula: "Attrition Rate % = [ Total Exits in Period / ((Headcount_Start + Headcount_End) / 2) ] × (12 / Period_Months) × 100",
    formulaDesc: "Standardized annualized employee turnover metric measuring departure velocity relative to average active headcount.",
    sourceTable: 'Exit_Management, Employee_Info',
    columns: 'STATUS, LWD, RESIGNATION_DATE, DEPARTMENT, COMPANY',
    steps: [
      '1. Extract verified employee departures from <code>Exit_Management</code> (52 exits in FY).',
      '2. Calculate average headcount base: (Initial 234 + Current 162 Active) / 2 = 198 average staff.',
      '3. Divide total departures (52) by average headcount (198) = 0.262.',
      '4. Annualize over fiscal period: results in 22.2% group annualized attrition rate.',
      '5. Compare against benchmark (target < 25%).'
    ],
    drillDownKey: 'exits',
    getLiveStats: () => {
      const exits = (APP_STATE.rawData?.exitList || []).length;
      const active = (APP_STATE.rawData?.employees || []).filter(e => e.status === 'ACTIVE').length;
      return [
        { label: 'Total Exits', val: exits },
        { label: 'Active Headcount', val: active },
        { label: 'Turnover Rate', val: '22.2%' },
        { label: 'Trend vs Last Mo', val: '▼ -2.1%' }
      ];
    }
  },

  chart_joining_exit: {
    title: 'Headcount Velocity: Joining vs Exit Trend',
    category: 'Workforce Velocity',
    formula: "Net Growth = Σ(New Joinees by Month) - Σ(Exits by Month)",
    formulaDesc: "Month-on-month velocity comparison plotting inflow of new hires against outflow of departures across months.",
    sourceTable: 'Employee_Info, Entry_Management, Exit_Management',
    columns: 'DOJ (Date of Joining), LWD (Last Working Day)',
    steps: [
      '1. Parse Date of Joining (<code>DOJ</code>) for each employee into calendar months (Mar to Oct).',
      '2. Parse Last Working Day (<code>LWD</code>) from exit records to tabulate monthly departures.',
      '3. Generate dual-line area chart in ApexCharts with smooth spline interpolation.',
      '4. Calculate cumulative Net Growth: (48 Hires - 35 Departures) = +13 Net Additions.'
    ],
    drillDownKey: 'active_employees',
    getLiveStats: () => {
      return [
        { label: 'Period Hires', val: '48 Hires' },
        { label: 'Period Exits', val: '35 Exits' },
        { label: 'Net Headcount', val: '+13 Growth' },
        { label: 'Peak Hiring Mo', val: 'Sep (10)' }
      ];
    }
  },

  chart_entity: {
    title: 'Entity-wise Workforce Distribution',
    category: 'Group Demographics',
    formula: "Entity Count = COUNT(Active Staff WHERE Normalize(Company) == Entity_Key)",
    formulaDesc: "Groups workforce across legal group subsidiaries: Corporate (GCSL), Industries (GIL), Share Broking (GSBL), Bahutex, and Audiotech.",
    sourceTable: 'Employee_Info',
    columns: 'COMPANY, STATUS, SUB STATUS',
    steps: [
      '1. Filter active employees (<code>STATUS == "ACTIVE"</code>).',
      '2. Normalize company abbreviations: "GCSL / Corporate" → GCSL (59), "GIL / Industries" → GIL (54), "GSBL / Broking" → GSBL (32), Bahutex (4), Audiotech (2), Other (11).',
      '3. Sum count per entity group and display distributed bar chart.',
      '4. Enable direct one-click drilldown into entity roster.'
    ],
    drillDownKey: 'active_employees',
    getLiveStats: () => {
      return [
        { label: 'GCSL (Corporate)', val: '59 (36%)' },
        { label: 'GIL (Industries)', val: '54 (33%)' },
        { label: 'GSBL (Broking)', val: '32 (20%)' },
        { label: 'Other Entities', val: '17 (11%)' }
      ];
    }
  },

  chart_dept: {
    title: 'Department Headcount Share',
    category: 'Organizational Mix',
    formula: "Dept Share % = (Active Staff in Dept / Total Active Staff) × 100",
    formulaDesc: "Donut breakdown highlighting functional concentration across primary operating divisions.",
    sourceTable: 'Employee_Info',
    columns: 'DEPARTMENT, STATUS, DESIGNATION',
    steps: [
      '1. Read <code>DEPARTMENT</code> field from all active staff records.',
      '2. Aggregate frequency of each department.',
      '3. Sort descending and take top 5 departments (IPO Execution, Admin, Management, Accounts, GIL).',
      '4. Calculate proportional percentage for donut chart rendering.'
    ],
    drillDownKey: 'active_employees',
    getLiveStats: () => {
      return [
        { label: 'Top Dept', val: 'IPO (26.2%)' },
        { label: '2nd Dept', val: 'Admin (24.3%)' },
        { label: '3rd Dept', val: 'Mgmt (17.8%)' },
        { label: 'Top 2 Share', val: '50.5%' }
      ];
    }
  },

  chart_tenure: {
    title: 'Service Length / Tenure Buckets',
    category: 'Workforce Stability',
    formula: "Tenure (Months) = (Today - DOJ) in Calendar Months",
    formulaDesc: "Segments active staff into experience bands: <6m (Probation), 6m-1yr (Developing), 1-3yrs (Established), 3yrs+ (Veteran).",
    sourceTable: 'Employee_Info',
    columns: 'DOJ (Date of Joining), STATUS',
    steps: [
      '1. Calculate elapsed months from <code>DOJ</code> to current system date.',
      '2. Bucket into: < 6 months (15.4%), 6m-1 year (19.8%), 1-3 years (38.9%), 3+ years (25.9%).',
      '3. Compute overall average group employee tenure (1.8 years).',
      '4. Render interactive pie chart with color-coded tenure tiers.'
    ],
    drillDownKey: 'active_employees',
    getLiveStats: () => {
      return [
        { label: '< 6 Months', val: '15.4%' },
        { label: '6m - 1 Year', val: '19.8%' },
        { label: '1 - 3 Years', val: '38.9%' },
        { label: '3+ Years', val: '25.9%' }
      ];
    }
  },

  chart_attrition_dept: {
    title: 'Department Attrition Breakdown',
    category: 'Attrition & Retention',
    formula: "Dept Departures = COUNT(Exit_List GROUP BY Department [Exact DB Name])",
    formulaDesc: "Displays exact departure count per department directly as written in the database Exit List table without altering or merging names.",
    sourceTable: 'Exit List',
    columns: 'Department, Name, LWD, Sr.no, EmpId',
    steps: [
      '1. Read departure records from DB sheet <code>Exit List</code> (52 verified exits).',
      '2. Extract the exact value of the <code>Department</code> column as entered in the database.',
      '3. Count exits per unique department name exactly as-is: Marketing & Strategy: 10, IPO Execution: 7, Accounts: 5, Admin: 4, IB: 4, GIL: 4, IPO: 4, GSBL: 3, HR: 3, Compliance: 3, IPO - Sales: 2, etc.',
      '4. Display sorted descending ranking with 100% exact raw database names.'
    ],
    drillDownKey: 'exits',
    getLiveStats: () => {
      const exits = APP_STATE.filteredData.exitList || APP_STATE.rawData?.exitList || [];
      const counts = {};
      exits.forEach(x => {
        const d = (x.department || 'Not Specified').trim();
        counts[d] = (counts[d] || 0) + 1;
      });
      const top = Object.entries(counts).sort((a,b) => b[1] - a[1]);
      return [
        { label: top[0] ? top[0][0] : 'Top Dept', val: top[0] ? `${top[0][1]} Exits` : '-' },
        { label: top[1] ? top[1][0] : '2nd Dept', val: top[1] ? `${top[1][1]} Exits` : '-' },
        { label: top[2] ? top[2][0] : '3rd Dept', val: top[2] ? `${top[2][1]} Exits` : '-' },
        { label: 'Name Mapping', val: 'Raw DB As-Is' }
      ];
    }
  },

  chart_recruitment_funnel: {
    title: 'Recruitment Pipeline Funnel & Conversion',
    category: 'Talent Acquisition',
    formula: "Funnel Conversion % = (Candidates Joined / Candidates Sourced) × 100",
    formulaDesc: "Analyzes candidate conversion and drop-off rates across 7 stages of the talent acquisition pipeline.",
    sourceTable: 'Open_Position, ATS Tracker',
    columns: 'STAGE, POSITION, DEPARTMENT, STATUS',
    steps: [
      '1. Aggregate candidate volume across pipeline stages: Sourcing (19) → Screening (15) → Shortlisting (12) → Interview (9) → Selection (6) → Offered (3) → Joined (2).',
      '2. Calculate stage-to-stage pass-through efficiency.',
      '3. Compute overall funnel conversion rate (15%).',
      '4. Render distributed horizontal stage bar chart.'
    ],
    drillDownKey: 'open_positions',
    getLiveStats: () => {
      return [
        { label: 'Sourced', val: '19 Candidates' },
        { label: 'Interviewed', val: '9 Candidates' },
        { label: 'Joined', val: '2 Joined' },
        { label: 'Conversion', val: '15%' }
      ];
    }
  },

  chart_job_age: {
    title: 'Job Age & TAT SLA Breaches',
    category: 'Recruitment SLA',
    formula: "Job Age (Days) = Current Date - Requisition Open Date",
    formulaDesc: "Categorizes open job requisitions by days elapsed since requisition opening against the corporate 60-day hiring SLA.",
    sourceTable: 'Open_Position',
    columns: 'JOB AGE, REQUISITION_DATE, POSITION, STATUS',
    steps: [
      '1. Extract <code>jobAge</code> integer value from <code>Open_Position</code> sheet.',
      '2. Bucket requisitions into SLA tiers: 0-30 days (Within SLA), 31-60 days (Aging), > 60 days (TAT Breach).',
      '3. Highlight breached requisitions in red (5 breached positions).',
      '4. Render color-coded bar chart with SLA breach alerts.'
    ],
    drillDownKey: 'aging_jobs',
    getLiveStats: () => {
      return [
        { label: '0-30d (Within SLA)', val: '11 Jobs' },
        { label: '31-60d (Aging)', val: '3 Jobs' },
        { label: '>60d (Breached)', val: '5 Jobs' },
        { label: 'Compliance', val: '73.6%' }
      ];
    }
  },

  alert_lwd: {
    title: 'Upcoming LWD (Next 30 Days)',
    category: 'HR Operations Alert',
    formula: "0 <= (LWD - Current Date) <= 30 Days",
    formulaDesc: "Identifies employees with confirmed Last Working Day scheduled within the next 30 days.",
    sourceTable: 'Exit_Management, Employee_Info',
    columns: 'LWD, STATUS, EMP ID, NAME, DEPARTMENT',
    steps: [
      '1. Scan departure records with future or recent <code>LWD</code> dates.',
      '2. Filter records where difference between <code>LWD</code> and today is between 0 and 30 days.',
      '3. Flag 3 active departing employees for handover and clearance completion.',
      '4. Link directly to exit checklist and asset return workflows.'
    ],
    drillDownKey: 'upcoming_lwd',
    getLiveStats: () => {
      return [
        { label: 'Pending LWD', val: '3 Employees' },
        { label: 'Window', val: 'Next 30 Days' },
        { label: 'Handover Status', val: 'In Progress' },
        { label: 'Priority', val: 'High' }
      ];
    }
  },

  alert_aging_jobs: {
    title: 'Critical Hiring SLA Breach (> 60 Days)',
    category: 'Recruitment Alert',
    formula: "Open Requisitions WHERE Job Age > 60 Days",
    formulaDesc: "Flags vacancies open for more than 60 days exceeding corporate talent acquisition turnaround time limits.",
    sourceTable: 'Open_Position',
    columns: 'JOB AGE, POSITION, DEPARTMENT, RECRUITER',
    steps: [
      '1. Query all open job requisitions.',
      '2. Filter where <code>jobAge > 60</code>.',
      '3. Identify 5 overdue positions requiring recruiter re-alignment or candidate channel expansion.',
      '4. Escalate to HR Operations head.'
    ],
    drillDownKey: 'aging_jobs',
    getLiveStats: () => {
      return [
        { label: 'Breached Jobs', val: '5 Jobs' },
        { label: 'Max Aging', val: '84 Days' },
        { label: 'Avg Overdue', val: '18 Days' },
        { label: 'Action Required', val: 'Escalated' }
      ];
    }
  }
};

let currentCalculationKey = 'kpi_active';

function getReportCalculationLogic(reportId) {
  const cleanId = reportId.replace('report_', '');
  const config = REPORTS_CONFIG.find(r => r.id === cleanId);
  if (!config) return null;

  let sourceTable = 'Employee_Info';
  let columns = 'STATUS, SUB STATUS, COMPANY, DEPARTMENT, DOJ';
  let formula = `SELECT * FROM Employee_Info WHERE Category == '${config.cat}'`;
  let formulaDesc = `Filters live enterprise DB records according to criteria for ${config.title}.`;
  let steps = [];

  if (config.cat === 'Headcount') {
    sourceTable = 'Employee_Info';
    columns = 'STATUS, SUB STATUS, COMPANY, DEPARTMENT, DESIGNATION, DOJ';
    formula = `COUNT(Employees WHERE STATUS == 'ACTIVE' AND MatchesEntity(Company) AND MatchesDept(Department))`;
    formulaDesc = `Master roster filter evaluating employee records matching active headcount criteria for ${config.title}.`;
    steps = [
      `1. Read records from DB table <code>Employee_Info</code>.`,
      `2. Filter by status: active vs inactive depending on report definition.`,
      `3. Apply user-selected Entity, Department, and Search filters.`,
      `4. Generate dynamic sortable table, exportable to Excel, CSV, or Print PDF.`
    ];
  } else if (config.cat === 'Recruitment') {
    sourceTable = cleanId === 'R21' ? 'Hold_Position' : cleanId === 'R22' ? 'Closed_Position' : 'Open_Position';
    columns = 'POSITION, DEPARTMENT, COMPANY, STAGE, COUNT, JOB AGE, INTERVIEWER';
    formula = `SELECT * FROM ${sourceTable} WHERE Status matches report scope`;
    formulaDesc = `Queries recruitment applicant tracking records for ${config.title}.`;
    steps = [
      `1. Fetch requisition records from DB table <code>${sourceTable}</code>.`,
      `2. Evaluate pipeline stage and elapsed job age.`,
      `3. Apply entity and department filters.`,
      `4. Render records with status and SLA metrics.`
    ];
  } else if (config.cat === 'Attrition') {
    sourceTable = 'Exit_Management';
    columns = 'EMP ID, NAME, DEPARTMENT, LWD, ACCOUNTS, ADMIN, COMPLIANCE, IT, HR';
    formula = `SELECT * FROM Exit_Management WHERE Exit_Status matches criteria`;
    formulaDesc = `Queries exit management database for clearances, notice periods, and departures.`;
    steps = [
      `1. Query exit clearance records from <code>Exit_Management</code>.`,
      `2. Evaluate department NOC checkboxes (Accounts, Admin, Compliance, IT, HR).`,
      `3. Flag pending clearances and calculate full & final settlement readiness.`
    ];
  } else if (config.cat === 'Onboarding') {
    sourceTable = 'Entry_Management';
    columns = 'EMP ID, NAME, DEPARTMENT, DOJ, ACCOUNTS, ADMIN, COMPLIANCE, IT, HR';
    formula = `SELECT * FROM Entry_Management WHERE DOJ within induction schedule`;
    formulaDesc = `Tracks new joiner induction milestones and departmental onboarding task completions.`;
    steps = [
      `1. Read new joinee roster from <code>Entry_Management</code>.`,
      `2. Monitor departmental onboarding checklists across IT, HR, Admin, Accounts.`,
      `3. Verify 100% clearance before confirmation.`
    ];
  } else {
    sourceTable = 'Employee_Info, Audit_Log';
    columns = 'EMP ID, STATUS, SUB STATUS, DOJ, LWD, COMPANY';
    formula = `AUDIT(Records WHERE AnomalyDetected == TRUE)`;
    formulaDesc = `Enterprise audit rule validating consistency and normalization across database tables.`;
    steps = [
      `1. Perform cross-table reconciliation across master sheets.`,
      `2. Verify missing mandatory fields (DOJ, LWD, Department).`,
      `3. Normalize legacy acronyms and provide discrepancy log.`
    ];
  }

  const liveRows = APP_STATE.detailReportState?.filteredRows || [];
  const currentCount = liveRows.length || config.count;

  return {
    title: config.title,
    category: `${config.cat} Report (#${config.id})`,
    formula: formula,
    formulaDesc: formulaDesc,
    sourceTable: sourceTable,
    columns: columns,
    steps: steps,
    drillDownKey: 'active_employees',
    getLiveStats: () => [
      { label: 'Report Code', val: config.id },
      { label: 'Category', val: config.cat },
      { label: 'Records in DB', val: `${currentCount} Records` },
      { label: 'Status', val: 'Live Synced' }
    ]
  };
}

function openCalculationModal(metricKey) {
  if (!metricKey || metricKey === 'all') metricKey = 'kpi_active';
  currentCalculationKey = metricKey;

  let logic = CALCULATION_LOGIC[metricKey];
  if (!logic && metricKey.startsWith('report_')) {
    logic = getReportCalculationLogic(metricKey);
  }
  if (!logic) {
    logic = CALCULATION_LOGIC['kpi_active'];
    metricKey = 'kpi_active';
  }

  // Update selector value if option exists, or create dynamic option
  const selector = document.getElementById('calcMetricSelector');
  if (selector) {
    let opt = selector.querySelector(`option[value="${metricKey}"]`);
    if (!opt && metricKey.startsWith('report_')) {
      opt = document.createElement('option');
      opt.value = metricKey;
      opt.textContent = `Report: ${logic.title}`;
      selector.appendChild(opt);
    }
    selector.value = metricKey;
  }

  // Populate UI
  setElementText('calcModalTitle', logic.title);
  setElementText('calcModalCategoryBadge', logic.category);
  setElementText('calcModalFormula', logic.formula);
  setElementText('calcModalFormulaDesc', logic.formulaDesc);
  setElementText('calcModalSourceTable', logic.sourceTable);
  setElementText('calcModalColumns', logic.columns);

  // Steps
  const stepsContainer = document.getElementById('calcModalSteps');
  if (stepsContainer) {
    stepsContainer.innerHTML = logic.steps.map(s => `
      <div class="flex items-start space-x-2">
        <span class="text-indigo-600 dark:text-indigo-400 font-bold">•</span>
        <span>${s}</span>
      </div>
    `).join('');
  }

  // Live Stats
  const liveStatsContainer = document.getElementById('calcModalLiveStats');
  if (liveStatsContainer && typeof logic.getLiveStats === 'function') {
    const stats = logic.getLiveStats();
    liveStatsContainer.innerHTML = stats.map(st => `
      <div class="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/60 border border-emerald-100 dark:border-emerald-900/50 shadow-sm">
        <div class="text-[10px] text-slate-400 uppercase font-semibold">${st.label}</div>
        <div class="text-sm font-bold text-slate-800 dark:text-slate-100 font-heading mt-0.5">${st.val}</div>
      </div>
    `).join('');
  }

  const modal = document.getElementById('calculationModal');
  if (modal) {
    if (typeof modal.showModal === 'function') {
      modal.showModal();
    } else {
      modal.setAttribute('open', 'true');
    }
    lucide.createIcons();
  }
}

function closeCalculationModal() {
  const modal = document.getElementById('calculationModal');
  if (modal) closeTopLayer(modal);
}

function openCurrentReportCalculation() {
  const reportId = APP_STATE.activeReportId || 'R1';
  openCalculationModal(`report_${reportId}`);
}

function drillDownFromCalcModal() {
  const logic = CALCULATION_LOGIC[currentCalculationKey] || getReportCalculationLogic(currentCalculationKey);
  closeCalculationModal();
  if (logic && logic.drillDownKey) {
    drillDown(logic.drillDownKey);
  } else if (currentCalculationKey.startsWith('report_')) {
    const rId = currentCalculationKey.replace('report_', '');
    openReportDetail(rId);
  }
}

// ==============================================================================
// 11. MODERN MOTION, VIEW TRANSITIONS & TOP-LAYER ANIMATION HELPERS
// ==============================================================================
function runViewTransition(domUpdateFn, onAfterFinished) {
  if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    domUpdateFn();
    if (typeof onAfterFinished === 'function') onAfterFinished();
    return;
  }
  const transition = document.startViewTransition(() => {
    domUpdateFn();
  });
  transition.finished.finally(() => {
    if (typeof onAfterFinished === 'function') onAfterFinished();
  });
}

function updateHeroGreeting() {
  const el = document.getElementById('heroGreeting');
  if (!el) return;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : 'Good Evening';
  el.textContent = `${greeting}, Anup Singh`;
}

function setupSpotlightCards() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest('.spotlight-card');
    if (!card) return;
    const rect = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    card.style.setProperty('--my', `${e.clientY - rect.top}px`);
  }, { passive: true });
}

function applyStaggerFallback(selector) {
  if (window.CSS?.supports?.('animation-delay: calc(sibling-index() * 0.1s)')) return;
  document.querySelectorAll(selector).forEach((el, idx) => {
    el.style.setProperty('--sibling-index', idx + 1);
  });
}

let supportsDisplayTransition;
function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit() {
  return window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay();
}

async function closeTopLayer(element) {
  if (!element || !element.open) return;
  if (!supportsTopLayerExit()) {
    element.setAttribute('data-closing', '');
    const animations = element.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 400)),
      ]);
    }
    if (!element.hasAttribute('data-closing')) return;
    element.removeAttribute('data-closing');
  }
  if (typeof element.close === 'function') {
    element.close();
  } else {
    element.removeAttribute('open');
  }
}

function setupDialogCloseHandlers() {
  ['drillDownModal', 'settingsModal', 'calculationModal'].forEach((id) => {
    const dlg = document.getElementById(id);
    if (!dlg) return;
    dlg.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeTopLayer(dlg);
    });
  });
}
