(function (global) {
  'use strict';

  const LH = (global.LH = global.LH || {});

  const UNITS = ['g', 'kg', 'ml', 'l', '片', '件', '包', '瓶', '盒'];
  const DEFAULT_PANTRY_LOCATIONS = ['冷藏', '冷冻', '零食柜', '移动柜'];
  const DEFAULT_CONTAINER_CATEGORIES = ['储藏室柜子', '衣橱', '柜子', '电视柜', '厨房橱柜'];
  const SWITCH_DP_PRESETS = [
    { code: 'switch_1', label: '开关 1 (switch_1)' },
    { code: 'switch_2', label: '开关 2 (switch_2)' },
    { code: 'switch_3', label: '开关 3 (switch_3)' },
    { code: 'switch_led', label: '灯具 (switch_led)' },
    { code: 'switch', label: '插座/单开 (switch)' }
  ];

  const PRESET_REGIONS = ['新加坡', '马来西亚', '中国', '欧盟', '英国', '美国'];
  const REGION_CURRENCY_MAP = {
    '新加坡': 'SGD',
    '马来西亚': 'MYR',
    '中国': 'RMB',
    '欧盟': 'EUR',
    '欧洲': 'EUR',
    '英国': 'GBP',
    '美国': 'USD',
    '其他': 'OTHER'
  };
  const DEFAULT_EXCHANGE_RATES = {
    MYR: 3.3,
    RMB: 5.5,
    EUR: 1.45,
    GBP: 1.70,
    USD: 1.35,
    OTHER: 1.0
  };
  const SGD_PER_UNIT_CURRENCIES = ['USD', 'GBP', 'EUR'];
  const SUPPORTED_CURRENCIES = ['SGD', 'MYR', 'RMB', 'EUR', 'GBP', 'USD', 'OTHER'];

  function normalizeRegion(region) {
    if (region === '欧洲') return '欧盟';
    return region;
  }

  function isForeignToSgdRate(cur) {
    return SGD_PER_UNIT_CURRENCIES.indexOf(normalizeCurrency(cur)) !== -1;
  }

  function normalizeCurrency(cur) {
    if (cur === 'RM') return 'MYR';
    if (SUPPORTED_CURRENCIES.indexOf(cur) !== -1) return cur;
    return 'SGD';
  }

  function normalizeExchangeRates(ratesOrNum, rateFormatVersion) {
    if (typeof ratesOrNum === 'number') {
      return Object.assign({}, DEFAULT_EXCHANGE_RATES, {
        MYR: ratesOrNum > 0 ? ratesOrNum : DEFAULT_EXCHANGE_RATES.MYR
      });
    }
    const r = ratesOrNum || {};
    const result = {};
    Object.keys(DEFAULT_EXCHANGE_RATES).forEach(function (k) {
      const val = Number(r[k]);
      if (!Number.isFinite(val) || val <= 0) {
        result[k] = DEFAULT_EXCHANGE_RATES[k];
        return;
      }
      // 自动迁移旧版倒数汇率（例如 0.69/0.59/0.74）为 1 外币 = ? SGD
      if (rateFormatVersion !== 2 && SGD_PER_UNIT_CURRENCIES.indexOf(k) !== -1 && val < 1.0) {
        result[k] = DEFAULT_EXCHANGE_RATES[k];
        return;
      }
      result[k] = val;
    });
    return result;
  }

  /* ==================== ① 购物比价逻辑 ==================== */
  function getUnitNormalization(unit) {
    switch (unit) {
      case 'g':
        return {
          unitGroup: 'weight',
          unitBaseLabel: '每 100g',
          toBaseUnits: function (q) { return q / 100; }
        };
      case 'kg':
        return {
          unitGroup: 'weight',
          unitBaseLabel: '每 100g',
          toBaseUnits: function (q) { return (q * 1000) / 100; }
        };
      case 'ml':
        return {
          unitGroup: 'volume',
          unitBaseLabel: '每 100ml',
          toBaseUnits: function (q) { return q / 100; }
        };
      case 'l':
        return {
          unitGroup: 'volume',
          unitBaseLabel: '每 100ml',
          toBaseUnits: function (q) { return (q * 1000) / 100; }
        };
      default:
        return {
          unitGroup: 'count_' + unit,
          unitBaseLabel: '每 1 ' + unit,
          toBaseUnits: function (q) { return q; }
        };
    }
  }

  function convertToSgd(price, currency, exchangeRatesOrRmRate, customExchangeRatePerSgd) {
    const p = Number(price);
    if (!Number.isFinite(p) || p <= 0) return 0;
    const cur = normalizeCurrency(currency);
    if (cur === 'SGD') return p;
    const rates = normalizeExchangeRates(exchangeRatesOrRmRate, 2);
    if (cur === 'OTHER') {
      const otherRate = Number(customExchangeRatePerSgd) > 0 ? Number(customExchangeRatePerSgd) : Number(rates.OTHER);
      if (!Number.isFinite(otherRate) || otherRate <= 0) return 0;
      return p / otherRate;
    }
    const rate = Number(rates[cur]);
    if (!Number.isFinite(rate) || rate <= 0) return 0;
    if (isForeignToSgdRate(cur)) {
      return p * rate;
    }
    return p / rate;
  }

  function convertSgdToDisplay(sgdAmount, displayCurrency, exchangeRatesOrRmRate) {
    const val = Number(sgdAmount);
    if (!Number.isFinite(val)) return 0;
    const disp = normalizeCurrency(displayCurrency);
    if (disp === 'MYR') {
      const rates = normalizeExchangeRates(exchangeRatesOrRmRate, 2);
      return val * rates.MYR;
    }
    return val;
  }

  function formatLocationDisplay(region, storeName) {
    return [String(normalizeRegion(region) || '').trim(), String(storeName || '').trim()]
      .filter(Boolean)
      .join('｜');
  }

  function evaluatePriceRecord(record, exchangeRatesOrRmRate, displayCurrency) {
    const rates = normalizeExchangeRates(exchangeRatesOrRmRate, 2);
    const disp = normalizeCurrency(displayCurrency || 'SGD') === 'MYR' ? 'MYR' : 'SGD';
    const norm = getUnitNormalization(record.unit);
    const normCur = normalizeCurrency(record.currency);
    const priceInSgd = convertToSgd(
      record.price,
      normCur,
      rates,
      record.customExchangeRatePerSgd
    );
    const baseUnits = norm.toBaseUnits(Number(record.quantity));
    const unitPriceSgd = baseUnits > 0 ? priceInSgd / baseUnits : Number.POSITIVE_INFINITY;
    const priceInDisplay = convertSgdToDisplay(priceInSgd, disp, rates);
    const unitPriceDisplay = Number.isFinite(unitPriceSgd)
      ? convertSgdToDisplay(unitPriceSgd, disp, rates)
      : Number.POSITIVE_INFINITY;

    return Object.assign({}, record, {
      currency: normCur,
      priceInSgd: priceInSgd,
      priceInDisplay: priceInDisplay,
      displayCurrency: disp,
      unitGroup: norm.unitGroup,
      unitBaseLabel: norm.unitBaseLabel,
      unitPriceSgd: unitPriceSgd,
      unitPriceDisplay: unitPriceDisplay,
      isCheapest: false,
      locationDisplay: formatLocationDisplay(record.region, record.storeName)
    });
  }

  function buildProductComparisons(records, exchangeRatesOrRmRate, displayCurrency) {
    const rates = normalizeExchangeRates(exchangeRatesOrRmRate, 2);
    const disp = normalizeCurrency(displayCurrency || 'SGD') === 'MYR' ? 'MYR' : 'SGD';
    const byProduct = new Map();
    (records || []).forEach(function (rec) {
      const key = String(rec.productName || '').trim();
      if (!key) return;
      if (!byProduct.has(key)) byProduct.set(key, []);
      byProduct.get(key).push(rec);
    });

    const groups = [];
    byProduct.forEach(function (productRecords, productName) {
      const byUnitGroup = new Map();
      productRecords.forEach(function (rec) {
        const evaluated = evaluatePriceRecord(rec, rates, disp);
        if (!byUnitGroup.has(evaluated.unitGroup)) byUnitGroup.set(evaluated.unitGroup, []);
        byUnitGroup.get(evaluated.unitGroup).push(evaluated);
      });

      const unitGroups = [];
      byUnitGroup.forEach(function (list, unitGroup) {
        const sorted = list.slice().sort(function (a, b) {
          return a.unitPriceSgd - b.unitPriceSgd;
        });
        if (sorted.length > 0 && Number.isFinite(sorted[0].unitPriceSgd)) {
          sorted[0] = Object.assign({}, sorted[0], { isCheapest: true });
        }
        unitGroups.push({
          unitGroup: unitGroup,
          unitBaseLabel: sorted[0] ? sorted[0].unitBaseLabel : '',
          displayCurrency: disp,
          records: sorted
        });
      });

      groups.push({
        productName: productName,
        hasMixedUnits: unitGroups.length > 1,
        unitGroups: unitGroups
      });
    });

    return groups.sort(function (a, b) {
      return a.productName.localeCompare(b.productName, 'zh-CN');
    });
  }

  function getSavedProductNames(records) {
    const set = new Set();
    (records || []).forEach(function (r) {
      const n = String(r.productName || '').trim();
      if (n) set.add(n);
    });
    return Array.from(set).sort(function (a, b) {
      return a.localeCompare(b, 'zh-CN');
    });
  }

  /* ==================== ② 冰箱零食先吃清单逻辑 ==================== */
  function clampWarningDays(days) {
    const n = Math.round(Number(days));
    if (!Number.isFinite(n)) return 3;
    if (n < 1) return 1;
    if (n > 90) return 90;
    return n;
  }

  function parseLocalDate(dateStr) {
    const parts = String(dateStr || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some(function (n) { return !Number.isFinite(n); })) {
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    }
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function formatLocalDate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function getDaysUntilExpiry(expiryDateStr, now) {
    const ref = now || new Date();
    const todayMidnight = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
    const expMidnight = parseLocalDate(expiryDateStr);
    return Math.round((expMidnight.getTime() - todayMidnight.getTime()) / 86400000);
  }

  function classifyExpiryStatus(daysUntilExpiry, warningDays) {
    const warn = clampWarningDays(typeof warningDays === 'number' ? warningDays : 3);
    if (daysUntilExpiry < 0) return 'expired';
    if (daysUntilExpiry <= warn) return 'expiring_soon';
    return 'fresh';
  }

  function evaluatePantryItems(items, warningDays, now, sortBy) {
    const warn = clampWarningDays(typeof warningDays === 'number' ? warningDays : 3);
    const evaluated = (items || []).map(function (item) {
      const days = getDaysUntilExpiry(item.expiryDate, now);
      return Object.assign({}, item, {
        daysUntilExpiry: days,
        status: classifyExpiryStatus(days, warn)
      });
    });

    function sortItems(a, b) {
      if (sortBy === 'location') {
        return (
          String(a.location || '').localeCompare(String(b.location || ''), 'zh-CN') ||
          (a.daysUntilExpiry - b.daysUntilExpiry) ||
          String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN')
        );
      }
      if (sortBy === 'name') {
        return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN') || (a.daysUntilExpiry - b.daysUntilExpiry);
      }
      return (a.daysUntilExpiry - b.daysUntilExpiry) || String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
    }

    return {
      expired: evaluated.filter(function (i) { return i.status === 'expired'; }).sort(sortItems),
      expiringSoon: evaluated.filter(function (i) { return i.status === 'expiring_soon'; }).sort(sortItems),
      fresh: evaluated.filter(function (i) { return i.status === 'fresh'; }).sort(sortItems),
      allSorted: evaluated.slice().sort(sortItems)
    };
  }

  function formatExpiryCountdown(days) {
    if (days < 0) return '已过期 ' + Math.abs(days) + ' 天';
    if (days === 0) return '今天到期';
    return '还有 ' + days + ' 天';
  }

  function parsePantryQuantity(item) {
    const rawQty = String((item && item.quantity) != null ? item.quantity : '1').trim();
    const explicitUnit = String((item && item.unit) || '').trim();
    if (explicitUnit || /^\d+(?:\.\d+)?$/.test(rawQty)) {
      const num = Number(rawQty);
      return {
        count: Number.isFinite(num) && num > 0 ? num : null,
        unit: explicitUnit,
        raw: rawQty
      };
    }
    const match = rawQty.match(/^(\d+(?:\.\d+)?)\s*(.+)$/);
    if (match) {
      const num = Number(match[1]);
      return {
        count: Number.isFinite(num) && num > 0 ? num : null,
        unit: match[2].trim(),
        raw: rawQty
      };
    }
    return {
      count: null,
      unit: explicitUnit,
      raw: rawQty
    };
  }

  function formatPantryQuantity(item) {
    const parsed = parsePantryQuantity(item);
    if (parsed.count !== null) {
      return parsed.unit ? (parsed.count + ' ' + parsed.unit) : String(parsed.count);
    }
    return [parsed.raw || '1', parsed.unit].filter(Boolean).join(' ');
  }

  function canDecrementPantryItem(item) {
    const parsed = parsePantryQuantity(item);
    return Boolean(parsed.count !== null && parsed.count >= 2);
  }

  function decrementPantryQuantity(item) {
    const parsed = parsePantryQuantity(item);
    if (parsed.count === null || parsed.count < 2) return null;
    const nextCount = Math.max(1, Number((parsed.count - 1).toFixed(2)));
    return {
      quantity: String(nextCount),
      unit: parsed.unit
    };
  }

  function filterPantryItems(items, searchQuery) {
    const q = String(searchQuery || '').trim().toLowerCase();
    if (!q) return (items || []).slice();
    return (items || []).filter(function (item) {
      if (!item) return false;
      return (
        String(item.name || '').toLowerCase().indexOf(q) !== -1 ||
        String(item.location || '').toLowerCase().indexOf(q) !== -1 ||
        String(item.quantity || '').toLowerCase().indexOf(q) !== -1 ||
        String(item.unit || '').toLowerCase().indexOf(q) !== -1 ||
        String(item.expiryDate || '').toLowerCase().indexOf(q) !== -1
      );
    });
  }

  /* ==================== ③ 家里物品管理（收纳区：储藏室柜子 / 衣橱 / 柜子 / 电视柜 / 厨房橱柜） ==================== */
  function normalizeContainerCategory(cat) {
    const s = String(cat || '').trim();
    if (s === '箱子') return '储藏室柜子';
    return s || '储藏室柜子';
  }

  function parseItemBatchInput(text) {
    return String(text || '')
      .split(/[\r\n,，、;；]+/)
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
  }

  function filterHomeContainers(containers, categoryFilter, searchQuery, sortBy) {
    const q = String(searchQuery || '').trim().toLowerCase();
    const cat = String(categoryFilter || '全部');

    const result = [];
    (containers || []).forEach(function (c) {
      if (!c) return;
      if (cat !== '全部' && c.category !== cat) return;
      const items = Array.isArray(c.items) ? c.items : [];
      const matchedItemIds = [];

      if (q) {
        const containerMatches =
          String(c.name || '').toLowerCase().indexOf(q) !== -1 ||
          String(c.room || '').toLowerCase().indexOf(q) !== -1 ||
          String(c.category || '').toLowerCase().indexOf(q) !== -1;

        items.forEach(function (it) {
          if (String(it.name || '').toLowerCase().indexOf(q) !== -1) {
            matchedItemIds.push(it.id);
          }
        });

        if (!containerMatches && matchedItemIds.length === 0) {
          return;
        }
      }

      result.push(Object.assign({}, c, {
        items: items,
        matchedItemIds: matchedItemIds
      }));
    });

    return result.sort(function (a, b) {
      if (sortBy === 'name') {
        return (
          String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN') ||
          String(a.category || '').localeCompare(String(b.category || ''), 'zh-CN')
        );
      }
      if (sortBy === 'area') {
        return (
          String(a.category || '').localeCompare(String(b.category || ''), 'zh-CN') ||
          String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN')
        );
      }
      const ta = a.updatedAt || a.createdAt || '';
      const tb = b.updatedAt || b.createdAt || '';
      return String(tb).localeCompare(String(ta));
    });
  }

  function formatHomeContainerLocation(container) {
    if (!container) return '';
    const room = String(container.room || '').trim();
    const name = String(container.name || '').trim();
    const category = String(container.category || '').trim();
    const containerLabel = name ? (name + (category ? '（' + category + '）' : '')) : (category ? '（' + category + '）' : '');
    return [room, containerLabel].filter(Boolean).join(' · ');
  }

  function findHomeStorageMatches(containers, searchQuery) {
    const q = String(searchQuery || '').trim().toLowerCase();
    if (!q) return [];

    const itemMatches = [];
    const containerMatches = [];

    (containers || []).forEach(function (c) {
      if (!c) return;
      const items = Array.isArray(c.items) ? c.items : [];
      const locationText = formatHomeContainerLocation(c);
      let matchedItemInContainer = false;

      items.forEach(function (it) {
        if (it && String(it.name || '').toLowerCase().indexOf(q) !== -1) {
          matchedItemInContainer = true;
          itemMatches.push({
            type: 'item',
            itemId: it.id,
            itemName: it.name,
            containerId: c.id,
            containerName: c.name || '',
            category: c.category || '',
            room: c.room || '',
            locationText: locationText
          });
        }
      });

      if (!matchedItemInContainer) {
        const containerHits =
          String(c.name || '').toLowerCase().indexOf(q) !== -1 ||
          String(c.room || '').toLowerCase().indexOf(q) !== -1 ||
          String(c.category || '').toLowerCase().indexOf(q) !== -1;

        if (containerHits) {
          containerMatches.push({
            type: 'container',
            containerId: c.id,
            containerName: c.name || '',
            category: c.category || '',
            room: c.room || '',
            itemCount: items.length,
            locationText: locationText
          });
        }
      }
    });

    return itemMatches.concat(containerMatches);
  }

  /* ==================== ④ 智能开关与涂鸦 6 个月续期逻辑 ==================== */
  function extractTuyaSwitchCodes(statusList) {
    if (!Array.isArray(statusList)) return [];
    return statusList
      .filter(function (item) {
        return item &&
          typeof item.value === 'boolean' &&
          /^switch/i.test(String(item.code || ''));
      })
      .map(function (item) {
        return {
          code: String(item.code),
          value: Boolean(item.value)
        };
      });
  }

  function evaluateTuyaTrialStatus(expiryDateStr, now) {
    if (!expiryDateStr) {
      return {
        hasDate: false,
        daysLeft: null,
        status: 'none',
        label: '未登记 6 个月到期日'
      };
    }
    const daysLeft = getDaysUntilExpiry(expiryDateStr, now);
    if (daysLeft < 0) {
      return {
        hasDate: true,
        daysLeft: daysLeft,
        status: 'expired',
        label: '免费试用已过期 ' + Math.abs(daysLeft) + ' 天'
      };
    }
    if (daysLeft <= 20) {
      return {
        hasDate: true,
        daysLeft: daysLeft,
        status: 'renew_soon',
        label: '即将到期（剩 ' + daysLeft + ' 天）'
      };
    }
    return {
      hasDate: true,
      daysLeft: daysLeft,
      status: 'ok',
      label: '免费期剩余 ' + daysLeft + ' 天'
    };
  }

  function computeTuyaRenewalPlan(baseDate) {
    const start = baseDate ? new Date(baseDate) : new Date();
    const exp = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 180);
    const rem = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 165, 10, 0, 0, 0);
    return {
      trialExpiryDate: formatLocalDate(exp),
      reminderDate: formatLocalDate(rem),
      reminderTriggerAtISO: rem.toISOString()
    };
  }

  function computeReminderFromExpiry(expiryDateStr) {
    const exp = parseLocalDate(expiryDateStr);
    const rem = new Date(exp.getFullYear(), exp.getMonth(), exp.getDate() - 15, 10, 0, 0, 0);
    return {
      reminderDate: formatLocalDate(rem),
      reminderTriggerAtISO: rem.toISOString()
    };
  }

  function normalizeTuyaTrialMeta(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const fn = String(r.edgeFunctionName || '').trim() || 'tuya-switch';
    return {
      edgeFunctionName: fn,
      trialExpiryDate: typeof r.trialExpiryDate === 'string' ? r.trialExpiryDate : '',
      renewalReminderId: typeof r.renewalReminderId === 'string' ? r.renewalReminderId : '',
      updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : ''
    };
  }

  /* ==================== ⑤ 离线合并同步与日历链接 ==================== */
  function sanitizeSupabaseUrl(url) {
    return String(url || '')
      .trim()
      .replace(/\/rest\/v1\/?$/i, '')
      .replace(/\/+$/, '');
  }

  function mergeDeletedIds(a, b) {
    const result = {};
    [a || {}, b || {}].forEach(function (map) {
      Object.keys(map).forEach(function (id) {
        const ts = map[id];
        if (!id || !ts) return;
        if (!result[id] || ts > result[id]) {
          result[id] = ts;
        }
      });
    });
    return result;
  }

  function getItemTimestamp(item) {
    return (item && (item.updatedAt || item.createdAt)) || '';
  }

  function mergeItemList(local, remote, deletedIds) {
    const byId = new Map();
    (remote || []).forEach(function (item) {
      if (item && item.id) byId.set(item.id, item);
    });
    (local || []).forEach(function (item) {
      if (!item || !item.id) return;
      const existing = byId.get(item.id);
      if (!existing || getItemTimestamp(item) >= getItemTimestamp(existing)) {
        byId.set(item.id, item);
      }
    });

    const merged = [];
    byId.forEach(function (item) {
      const deletedAt = deletedIds && deletedIds[item.id];
      if (deletedAt && deletedAt >= getItemTimestamp(item)) {
        return;
      }
      merged.push(item);
    });

    return merged.sort(function (a, b) {
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
  }

  function mergeAppData(local, remote) {
    const deletedIds = mergeDeletedIds(local.deletedIds, remote.deletedIds);
    const localUpdatedAt = local.updatedAt || '';
    const remoteUpdatedAt = remote.updatedAt || '';
    const localIsNewer = localUpdatedAt >= remoteUpdatedAt;

    const chosenRates = normalizeExchangeRates(
      localIsNewer
        ? local.exchangeRates || local.exchangeRateRmPerSgd
        : remote.exchangeRates || remote.exchangeRateRmPerSgd,
      localIsNewer ? local.rateFormatVersion : remote.rateFormatVersion
    );

    const chosenDisp = normalizeCurrency(
      (localIsNewer ? local.displayUnitCurrency : remote.displayUnitCurrency) || 'SGD'
    ) === 'MYR'
      ? 'MYR'
      : 'SGD';

    const localMeta = normalizeTuyaTrialMeta(local.tuyaTrialMeta);
    const remoteMeta = normalizeTuyaTrialMeta(remote.tuyaTrialMeta);
    const pickLocalMeta = localMeta.updatedAt !== remoteMeta.updatedAt
      ? localMeta.updatedAt > remoteMeta.updatedAt
      : localIsNewer;
    const chosenTrialMeta = pickLocalMeta ? localMeta : remoteMeta;

    return {
      updatedAt: (localIsNewer ? localUpdatedAt : remoteUpdatedAt) || new Date().toISOString(),
      deletedIds: deletedIds,
      rateFormatVersion: 2,
      exchangeRateRmPerSgd: chosenRates.MYR,
      exchangeRates: chosenRates,
      displayUnitCurrency: chosenDisp,
      expiryWarningDays: clampWarningDays(
        localIsNewer ? local.expiryWarningDays : remote.expiryWarningDays
      ),
      customRegions: Array.from(new Set([].concat(remote.customRegions || [], local.customRegions || []))),
      customPantryLocations: Array.from(new Set([].concat(remote.customPantryLocations || [], local.customPantryLocations || []))),
      customContainerCategories: Array.from(new Set([].concat(remote.customContainerCategories || [], local.customContainerCategories || []))).filter(function (c) {
        return c && c !== '箱子';
      }),
      priceRecords: mergeItemList(local.priceRecords, remote.priceRecords, deletedIds),
      pantryItems: mergeItemList(local.pantryItems, remote.pantryItems, deletedIds),
      homeContainers: mergeItemList(local.homeContainers, remote.homeContainers, deletedIds),
      smartSwitches: mergeItemList(local.smartSwitches, remote.smartSwitches, deletedIds),
      tuyaTrialMeta: chosenTrialMeta,
      reminders: mergeItemList(local.reminders, remote.reminders, deletedIds)
    };
  }

  function formatGcalUtc(date) {
    const d = new Date(date);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  }

  function buildGoogleCalendarUrl(reminder) {
    const start = new Date(reminder.triggerAtISO);
    const end = new Date(start.getTime() + 15 * 60 * 1000);
    const dates = formatGcalUtc(start) + '/' + formatGcalUtc(end);
    const details = [reminder.body || '', reminder.attachmentUrl ? '链接: ' + reminder.attachmentUrl : '']
      .filter(Boolean)
      .join('\n');
    return (
      'https://calendar.google.com/calendar/render?action=TEMPLATE' +
      '&text=' + encodeURIComponent(reminder.title || '') +
      '&dates=' + encodeURIComponent(dates) +
      '&details=' + encodeURIComponent(details)
    );
  }

  LH.logic = {
    UNITS: UNITS,
    DEFAULT_PANTRY_LOCATIONS: DEFAULT_PANTRY_LOCATIONS,
    DEFAULT_CONTAINER_CATEGORIES: DEFAULT_CONTAINER_CATEGORIES,
    SWITCH_DP_PRESETS: SWITCH_DP_PRESETS,
    PRESET_REGIONS: PRESET_REGIONS,
    REGION_CURRENCY_MAP: REGION_CURRENCY_MAP,
    DEFAULT_EXCHANGE_RATES: DEFAULT_EXCHANGE_RATES,
    SGD_PER_UNIT_CURRENCIES: SGD_PER_UNIT_CURRENCIES,
    SUPPORTED_CURRENCIES: SUPPORTED_CURRENCIES,
    normalizeRegion: normalizeRegion,
    isForeignToSgdRate: isForeignToSgdRate,
    normalizeCurrency: normalizeCurrency,
    normalizeExchangeRates: normalizeExchangeRates,
    getUnitNormalization: getUnitNormalization,
    convertToSgd: convertToSgd,
    convertSgdToDisplay: convertSgdToDisplay,
    formatLocationDisplay: formatLocationDisplay,
    evaluatePriceRecord: evaluatePriceRecord,
    buildProductComparisons: buildProductComparisons,
    getSavedProductNames: getSavedProductNames,
    clampWarningDays: clampWarningDays,
    parseLocalDate: parseLocalDate,
    formatLocalDate: formatLocalDate,
    getDaysUntilExpiry: getDaysUntilExpiry,
    classifyExpiryStatus: classifyExpiryStatus,
    evaluatePantryItems: evaluatePantryItems,
    formatExpiryCountdown: formatExpiryCountdown,
    parsePantryQuantity: parsePantryQuantity,
    formatPantryQuantity: formatPantryQuantity,
    canDecrementPantryItem: canDecrementPantryItem,
    decrementPantryQuantity: decrementPantryQuantity,
    filterPantryItems: filterPantryItems,
    normalizeContainerCategory: normalizeContainerCategory,
    parseItemBatchInput: parseItemBatchInput,
    filterHomeContainers: filterHomeContainers,
    formatHomeContainerLocation: formatHomeContainerLocation,
    findHomeStorageMatches: findHomeStorageMatches,
    extractTuyaSwitchCodes: extractTuyaSwitchCodes,
    evaluateTuyaTrialStatus: evaluateTuyaTrialStatus,
    computeTuyaRenewalPlan: computeTuyaRenewalPlan,
    computeReminderFromExpiry: computeReminderFromExpiry,
    normalizeTuyaTrialMeta: normalizeTuyaTrialMeta,
    sanitizeSupabaseUrl: sanitizeSupabaseUrl,
    mergeDeletedIds: mergeDeletedIds,
    mergeItemList: mergeItemList,
    mergeAppData: mergeAppData,
    buildGoogleCalendarUrl: buildGoogleCalendarUrl
  };
})(window);
