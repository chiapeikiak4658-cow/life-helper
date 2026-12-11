(function (global) {
  'use strict';

  const LH = (global.LH = global.LH || {});

  const DATA_KEY = 'life_helper_pwa_data_v1';
  const SYNC_KEY = 'life_helper_pwa_sync_v1';
  const DEFAULT_SUPABASE_URL = 'https://zircfwchexloehmkfgtu.supabase.co';
  const DEFAULT_SUPABASE_KEY = 'sb_publishable_5tSunMMjoaT01aA0Gi6sMw_GmozUxeM';

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function createInitialData() {
    const defaultRates = LH.logic
      ? Object.assign({}, LH.logic.DEFAULT_EXCHANGE_RATES)
      : { MYR: 3.3, RMB: 5.5, EUR: 1.45, GBP: 1.70, USD: 1.35, OTHER: 1.0 };

    return {
      updatedAt: new Date(0).toISOString(),
      deletedIds: {},
      rateFormatVersion: 2,
      exchangeRateRmPerSgd: defaultRates.MYR,
      exchangeRates: defaultRates,
      displayUnitCurrency: 'SGD',
      customRegions: [],
      priceRecords: [],
      expiryWarningDays: 3,
      customPantryLocations: [],
      pantryItems: [],
      customContainerCategories: [],
      homeContainers: [],
      smartSwitches: [],
      tuyaTrialMeta: {
        edgeFunctionName: 'tuya-switch',
        trialExpiryDate: '',
        renewalReminderId: '',
        updatedAt: ''
      },
      reminders: []
    };
  }

  function normalizeData(raw) {
    const base = createInitialData();
    if (!raw || typeof raw !== 'object') return base;

    const rates = LH.logic
      ? LH.logic.normalizeExchangeRates(raw.exchangeRates || raw.exchangeRateRmPerSgd, raw.rateFormatVersion)
      : Object.assign({}, base.exchangeRates, raw.exchangeRates || {});

    const warnDays = LH.logic
      ? LH.logic.clampWarningDays(raw.expiryWarningDays)
      : (Number(raw.expiryWarningDays) >= 1 && Number(raw.expiryWarningDays) <= 90 ? Math.round(Number(raw.expiryWarningDays)) : 3);

    const dispCur = raw.displayUnitCurrency === 'MYR' ? 'MYR' : 'SGD';
    const rawContainers = Array.isArray(raw.homeContainers) ? raw.homeContainers : [];
    const normalizedContainers = rawContainers.map(function (c) {
      const normCat = LH.logic
        ? LH.logic.normalizeContainerCategory(c && c.category)
        : (c && c.category === '箱子' ? '储藏室柜子' : ((c && c.category) || '储藏室柜子'));
      return Object.assign({}, c, {
        category: normCat,
        items: Array.isArray(c && c.items) ? c.items : []
      });
    });

    const rawContainerCats = Array.isArray(raw.customContainerCategories) ? raw.customContainerCategories : [];
    const cleanedContainerCats = rawContainerCats.filter(function (cat) {
      return cat && cat !== '箱子';
    });

    return Object.assign({}, base, raw, {
      updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : base.updatedAt,
      deletedIds: raw.deletedIds && typeof raw.deletedIds === 'object' && !Array.isArray(raw.deletedIds) ? raw.deletedIds : {},
      rateFormatVersion: 2,
      exchangeRateRmPerSgd: rates.MYR,
      exchangeRates: rates,
      displayUnitCurrency: dispCur,
      expiryWarningDays: warnDays,
      customRegions: Array.isArray(raw.customRegions) ? raw.customRegions : [],
      priceRecords: Array.isArray(raw.priceRecords) ? raw.priceRecords : [],
      customPantryLocations: Array.isArray(raw.customPantryLocations) ? raw.customPantryLocations : [],
      pantryItems: Array.isArray(raw.pantryItems) ? raw.pantryItems : [],
      customContainerCategories: cleanedContainerCats,
      homeContainers: normalizedContainers,
      smartSwitches: Array.isArray(raw.smartSwitches) ? raw.smartSwitches : [],
      tuyaTrialMeta: LH.logic
        ? LH.logic.normalizeTuyaTrialMeta(raw.tuyaTrialMeta)
        : Object.assign({}, base.tuyaTrialMeta, raw.tuyaTrialMeta && typeof raw.tuyaTrialMeta === 'object' ? raw.tuyaTrialMeta : {}, {
            edgeFunctionName: (raw.tuyaTrialMeta && String(raw.tuyaTrialMeta.edgeFunctionName || '').trim()) || 'tuya-switch'
          }),
      reminders: Array.isArray(raw.reminders) ? raw.reminders : []
    });
  }

  function loadData() {
    try {
      const raw = localStorage.getItem(DATA_KEY);
      return raw ? normalizeData(JSON.parse(raw)) : createInitialData();
    } catch (e) {
      return createInitialData();
    }
  }

  function saveData(data) {
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      return false;
    }
  }

  function createInitialSyncMeta() {
    return {
      config: { supabaseUrl: DEFAULT_SUPABASE_URL, supabaseAnonKey: DEFAULT_SUPABASE_KEY },
      session: null,
      hasPendingChanges: false,
      lastSyncedAt: null
    };
  }

  function loadSyncMeta() {
    try {
      const raw = localStorage.getItem(SYNC_KEY);
      if (!raw) return createInitialSyncMeta();
      const parsed = JSON.parse(raw);
      return {
        config: {
          supabaseUrl: (parsed.config && parsed.config.supabaseUrl) || DEFAULT_SUPABASE_URL,
          supabaseAnonKey: (parsed.config && parsed.config.supabaseAnonKey) || DEFAULT_SUPABASE_KEY
        },
        session: parsed.session || null,
        hasPendingChanges: Boolean(parsed.hasPendingChanges),
        lastSyncedAt: parsed.lastSyncedAt || null
      };
    } catch (e) {
      return createInitialSyncMeta();
    }
  }

  function saveSyncMeta(meta) {
    try {
      localStorage.setItem(SYNC_KEY, JSON.stringify(meta));
    } catch (e) {
      // ignore
    }
  }

  /**
   * 将用户选择的截图压缩到适合 localStorage / 云端存储的大小
   */
  function compressImageFile(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onerror = function () { reject(new Error('读取图片失败')); };
      reader.onload = function () {
        const img = new Image();
        img.onerror = function () { reject(new Error('图片格式不支持')); };
        img.onload = function () {
          const maxDim = 900;
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.72));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  LH.storage = {
    uid: uid,
    createInitialData: createInitialData,
    normalizeData: normalizeData,
    loadData: loadData,
    saveData: saveData,
    createInitialSyncMeta: createInitialSyncMeta,
    loadSyncMeta: loadSyncMeta,
    saveSyncMeta: saveSyncMeta,
    compressImageFile: compressImageFile
  };
})(window);
