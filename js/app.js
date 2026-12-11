(function (global) {
  'use strict';

  const LH = (global.LH = global.LH || {});

  const TAB_TITLES = {
    compare: '购物比价',
    pantry: '冰箱零食先吃清单',
    home: '家里物品管理',
    switches: '智能开关',
    reminders: '自订提醒'
  };

  const ADVANCE_OPTIONS = [
    { label: '仅准时', minutes: 0 },
    { label: '提前 15 分', minutes: 15 },
    { label: '提前 30 分', minutes: 30 },
    { label: '提前 1 小时', minutes: 60 },
    { label: '提前 1 天', minutes: 1440 }
  ];

  let appData = null;
  let activeTab = 'compare';
  let swRegistration = null;

  // 购物比价状态
  let regionMode = '马来西亚';
  let selectedCurrency = 'MYR';
  let selectedUnit = 'g';
  let moreRatesOpen = false;

  // 先吃清单状态
  let pantryViewMode = 'priority';
  let pantryLocFilter = '全部';
  let selectedPantryLoc = '冷藏';
  let pantrySortBy = 'expiry';

  // 家里物品管理状态
  let homeCatFilter = '全部';
  let selectedContainerCat = '储藏室柜子';
  let homeSortBy = 'name';

  // 智能开关状态
  let switchRoomFilter = '全部';
  let busySwitchIds = {};
  let tuyaTrialHighlighted = false;

  // 自订提醒与响铃引擎状态
  let selectedAdvanceMin = 0;
  let remImageDataUrl = '';
  let toastTimer = null;
  let audioCtx = null;
  let alarmLoopTimer = null;
  let activeAlarmReminderId = null;

  function $(id) {
    return document.getElementById(id);
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('show');
    }, 2600);
  }

  function mutateData(updater) {
    const next = updater(appData);
    next.updatedAt = new Date().toISOString();
    appData = next;
    LH.storage.saveData(appData);
    renderAll();
    LH.sync.markLocalChange(
      function () { return appData; },
      function (merged) {
        appData = merged;
        LH.storage.saveData(appData);
        renderAll();
      }
    );
  }

  function openModal(id) {
    $(id).classList.add('open');
  }

  function closeModal(id) {
    $(id).classList.remove('open');
  }

  function switchTab(tab) {
    activeTab = tab;
    $('header-title').textContent = TAB_TITLES[tab] || '牛牛生活小管家';
    ['compare', 'pantry', 'home', 'switches', 'reminders'].forEach(function (t) {
      $('tab-' + t).classList.toggle('hidden', t !== tab);
    });
    document.querySelectorAll('.nav-tab').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tab);
    });
  }

  /* ==================== ① 购物比价：多地区 + 非新加坡锁定币种 + SGD/MYR 单价 ==================== */
  function renderCurrencyControl() {
    const lockedPill = $('currency-locked-pill');
    const sgChips = $('currency-sg-chips');

    if (regionMode === '新加坡') {
      lockedPill.classList.add('hidden');
      sgChips.classList.remove('hidden');
      sgChips.innerHTML = LH.logic.SUPPORTED_CURRENCIES.map(function (c) {
        const label = c === 'OTHER' ? 'Other' : c;
        return (
          '<button type="button" class="chip-btn' + (selectedCurrency === c ? ' active' : '') + '" data-currency="' + c + '">' +
            esc(label) +
          '</button>'
        );
      }).join('');
    } else {
      sgChips.classList.add('hidden');
      lockedPill.classList.remove('hidden');
      const curLabel = selectedCurrency === 'OTHER' ? 'Other' : selectedCurrency;
      lockedPill.textContent = '🔒 固定货币：' + curLabel + '（' + (regionMode === '其他' ? '其他地区' : regionMode) + '）';
    }

    const rateBox = $('modal-rate-box');
    if (selectedCurrency === 'SGD') {
      rateBox.classList.add('hidden');
    } else {
      rateBox.classList.remove('hidden');
      const prefixText = $('modal-rate-prefix');
      const unitText = $('modal-rate-unit-text');
      const otherLabelInput = $('other-currency-label');
      const rateInput = $('modal-rate-input');

      if (selectedCurrency === 'OTHER') {
        $('modal-rate-label').textContent = '汇率 (1 SGD = ? Other) *';
        prefixText.textContent = '1 SGD =';
        unitText.classList.add('hidden');
        otherLabelInput.classList.remove('hidden');
        const otherDefault = (appData.exchangeRates && appData.exchangeRates.OTHER) || LH.logic.DEFAULT_EXCHANGE_RATES.OTHER;
        if (!rateInput.value && otherDefault) {
          rateInput.value = String(otherDefault);
        }
      } else if (LH.logic.isForeignToSgdRate(selectedCurrency)) {
        $('modal-rate-label').textContent = '当前汇率 (1 ' + selectedCurrency + ' = ? SGD) *';
        prefixText.textContent = '1 ' + selectedCurrency + ' =';
        unitText.textContent = 'SGD';
        unitText.classList.remove('hidden');
        otherLabelInput.classList.add('hidden');
        const curRate = (appData.exchangeRates && appData.exchangeRates[selectedCurrency]) || LH.logic.DEFAULT_EXCHANGE_RATES[selectedCurrency];
        if (curRate && document.activeElement !== rateInput) {
          rateInput.value = String(curRate);
        }
      } else {
        $('modal-rate-label').textContent = '当前汇率 (1 SGD = ? ' + selectedCurrency + ') *';
        prefixText.textContent = '1 SGD =';
        unitText.textContent = selectedCurrency;
        unitText.classList.remove('hidden');
        otherLabelInput.classList.add('hidden');
        const curRate = (appData.exchangeRates && appData.exchangeRates[selectedCurrency]) || LH.logic.DEFAULT_EXCHANGE_RATES[selectedCurrency];
        if (curRate && document.activeElement !== rateInput) {
          rateInput.value = String(curRate);
        }
      }
    }
  }

  function setPriceModalRegionMode(mode) {
    regionMode = mode;
    document.querySelectorAll('[data-region-mode]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-region-mode') === mode);
    });
    $('custom-region-wrap').classList.toggle('hidden', mode !== '其他');

    // 除了新加坡以外，一律强制锁定为该地区对应货币
    const mapped = LH.logic.REGION_CURRENCY_MAP[mode] || 'OTHER';
    selectedCurrency = mapped;
    if (mapped === 'OTHER') {
      $('modal-rate-input').value = '';
    }
    renderCurrencyControl();
  }

  function renderUnitChips() {
    $('unit-chips').innerHTML = LH.logic.UNITS.map(function (u) {
      return (
        '<button type="button" class="chip-btn' + (selectedUnit === u ? ' active' : '') + '" data-unit="' + u + '">' +
          esc(u) +
        '</button>'
      );
    }).join('');
  }

  function renderCustomRegionChips() {
    const box = $('custom-region-chips');
    const regions = appData.customRegions || [];
    if (!regions.length) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    box.classList.remove('hidden');
    const curVal = $('price-custom-region').value.trim();
    box.innerHTML = regions.map(function (r) {
      return (
        '<button type="button" class="chip-btn' + (curVal === r ? ' active' : '') + '" data-pick-custom-region="' + esc(r) + '">' +
          esc(r) +
        '</button>'
      );
    }).join('');
  }

  function openAddPriceModal(prefillProduct) {
    $('price-edit-id').value = '';
    $('price-modal-title').textContent = '添加购物比价记录';
    $('price-product').value = prefillProduct || '';
    $('price-amount').value = '';
    $('price-qty').value = '';
    $('price-store').value = '';
    $('price-custom-region').value = '';
    $('modal-rate-input').value = '';
    $('other-currency-label').value = '';
    selectedUnit = 'g';
    setPriceModalRegionMode('马来西亚');
    renderUnitChips();
    renderCustomRegionChips();
    openModal('modal-price');
  }

  function openEditPriceModal(id) {
    const rec = appData.priceRecords.find(function (r) { return r.id === id; });
    if (!rec) return;
    $('price-edit-id').value = rec.id;
    $('price-modal-title').textContent = '编辑比价记录';
    $('price-product').value = rec.productName || '';
    $('price-amount').value = String(rec.price);
    $('price-qty').value = String(rec.quantity);
    $('price-store').value = rec.storeName || '';
    selectedUnit = rec.unit || 'g';

    const normRegion = LH.logic.normalizeRegion(rec.region);
    if (normRegion === '新加坡' || LH.logic.PRESET_REGIONS.indexOf(normRegion) !== -1) {
      setPriceModalRegionMode(normRegion);
      $('price-custom-region').value = '';
    } else {
      setPriceModalRegionMode('其他');
      $('price-custom-region').value = rec.region || '';
    }

    if (normRegion === '新加坡') {
      selectedCurrency = LH.logic.normalizeCurrency(rec.currency || 'SGD');
    } else {
      selectedCurrency = LH.logic.REGION_CURRENCY_MAP[regionMode] || 'OTHER';
    }

    if (selectedCurrency === 'OTHER') {
      $('modal-rate-input').value = rec.customExchangeRatePerSgd ? String(rec.customExchangeRatePerSgd) : '';
      $('other-currency-label').value =
        rec.customCurrencyLabel && rec.customCurrencyLabel !== 'Other' ? rec.customCurrencyLabel : '';
    }

    renderCurrencyControl();
    renderUnitChips();
    renderCustomRegionChips();
    openModal('modal-price');
  }

  function renderCompare() {
    const rates = LH.logic.normalizeExchangeRates(appData.exchangeRates || appData.exchangeRateRmPerSgd);
    const myrInput = $('rate-myr-input');
    if (document.activeElement !== myrInput) {
      myrInput.value = String(rates.MYR);
    }

    document.querySelectorAll('[data-rate-cur]').forEach(function (inp) {
      const cur = inp.getAttribute('data-rate-cur');
      if (document.activeElement !== inp && rates[cur] !== undefined) {
        inp.value = String(rates[cur]);
      }
    });

    const dispCur = appData.displayUnitCurrency === 'MYR' ? 'MYR' : 'SGD';
    document.querySelectorAll('[data-disp-cur]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-disp-cur') === dispCur);
    });

    const savedNames = LH.logic.getSavedProductNames(appData.priceRecords);
    const chipsEl = $('saved-products-chips');
    if (savedNames.length) {
      chipsEl.classList.remove('hidden');
      chipsEl.innerHTML = savedNames.map(function (name) {
        return '<button type="button" class="chip-btn quick" data-quick-product="' + esc(name) + '">＋ ' + esc(name) + '</button>';
      }).join('');
    } else {
      chipsEl.classList.add('hidden');
      chipsEl.innerHTML = '';
    }

    const q = ($('compare-search').value || '').trim().toLowerCase();
    let groups = LH.logic.buildProductComparisons(appData.priceRecords, rates, dispCur);
    if (q) {
      groups = groups.filter(function (g) {
        return (
          g.productName.toLowerCase().includes(q) ||
          g.unitGroups.some(function (ug) {
            return ug.records.some(function (r) {
              return r.locationDisplay.toLowerCase().includes(q);
            });
          })
        );
      });
    }

    const listEl = $('compare-list');
    if (!groups.length) {
      listEl.innerHTML =
        '<div class="empty-box">' +
          '<div class="empty-title">还没有购物比价记录</div>' +
          '<div class="empty-sub">支持新加坡、马来西亚、中国、欧盟、英国、美国及其他地区，自动按 SGD / MYR 单价排序找出最便宜！</div>' +
        '</div>';
      return;
    }

    listEl.innerHTML = groups.map(function (group) {
      return (
        '<div class="card product-card">' +
          '<div class="product-head">' +
            '<h3 class="product-name">' + esc(group.productName) + '</h3>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-quick-product="' + esc(group.productName) + '">＋ 加一家店</button>' +
          '</div>' +
          (group.hasMixedUnits
            ? '<div class="warn-banner">⚠️ 该商品包含不同计价单位，已分开分组展示，不同单位不能直接比较。</div>'
            : '') +
          group.unitGroups.map(function (ug) {
            return (
              '<div>' +
                '<div class="unit-group-title">按 ' + esc(ug.unitBaseLabel) + ' 比较（' + esc(dispCur) + '）</div>' +
                ug.records.map(function (rec) {
                  let origStr = '';
                  if (rec.currency === dispCur) {
                    origStr = '原价 ' + esc(dispCur) + ' ' + Number(rec.price).toFixed(2);
                  } else if (rec.currency === 'OTHER') {
                    origStr =
                      '原价 ' + esc(rec.customCurrencyLabel || 'Other') + ' ' + Number(rec.price).toFixed(2) +
                      '（1 SGD = ' + esc(rec.customExchangeRatePerSgd || '-') + '，约 ' + esc(dispCur) + ' ' + rec.priceInDisplay.toFixed(2) + '）';
                  } else if (LH.logic.isForeignToSgdRate(rec.currency)) {
                    const rVal = rates[rec.currency] || LH.logic.DEFAULT_EXCHANGE_RATES[rec.currency];
                    origStr =
                      '原价 ' + esc(rec.currency) + ' ' + Number(rec.price).toFixed(2) +
                      '（1 ' + esc(rec.currency) + ' = ' + esc(rVal) + ' SGD，约 ' + esc(dispCur) + ' ' + rec.priceInDisplay.toFixed(2) + '）';
                  } else {
                    origStr =
                      '原价 ' + esc(rec.currency) + ' ' + Number(rec.price).toFixed(2) +
                      '（约 ' + esc(dispCur) + ' ' + rec.priceInDisplay.toFixed(2) + '）';
                  }
                  return (
                    '<div class="price-row' + (rec.isCheapest ? ' cheapest' : '') + '">' +
                      '<div style="min-width:0;flex:1;">' +
                        '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                          (rec.isCheapest ? '<span class="badge badge-cheapest">🏆 最便宜</span>' : '') +
                          '<strong>' + esc(rec.locationDisplay) + '</strong>' +
                        '</div>' +
                        '<div style="font-size:12px;color:var(--text-secondary);margin-top:4px;">' +
                          origStr + ' · ' + esc(rec.quantity) + esc(rec.unit) +
                        '</div>' +
                        '<div style="font-size:11px;color:var(--text-muted);margin-top:2px;">记录日期：' + esc(rec.recordedDate) + '</div>' +
                      '</div>' +
                      '<div class="price-col">' +
                        '<div>' +
                          '<div class="unit-price">' + esc(dispCur) + ' ' + rec.unitPriceDisplay.toFixed(2) + '</div>' +
                          '<div style="font-size:11px;color:var(--text-muted);">' + esc(rec.unitBaseLabel) + '</div>' +
                        '</div>' +
                        '<div style="display:flex;gap:8px;margin-top:6px;">' +
                          '<button type="button" class="btn btn-outline btn-xs" data-price-edit="' + esc(rec.id) + '">编辑</button>' +
                          '<button type="button" class="btn btn-danger-soft btn-xs" data-price-del="' + esc(rec.id) + '">删除</button>' +
                        '</div>' +
                      '</div>' +
                    '</div>'
                  );
                }).join('') +
              '</div>'
            );
          }).join('') +
        '</div>'
      );
    }).join('');
  }

  /* ==================== ② 冰箱零食先吃清单（1-90天可选 + 已过期全红高亮） ==================== */
  function getAllPantryLocations() {
    return Array.from(new Set(LH.logic.DEFAULT_PANTRY_LOCATIONS.concat(appData.customPantryLocations || [])));
  }

  function renderPantryFormLocChips() {
    const locs = getAllPantryLocations();
    $('pantry-form-loc-chips').innerHTML = locs.map(function (loc) {
      return (
        '<button type="button" class="chip-btn' + (selectedPantryLoc === loc ? ' active' : '') + '" data-pantry-form-loc="' + esc(loc) + '">' +
          esc(loc) +
        '</button>'
      );
    }).join('');
  }

  function openAddPantryModal() {
    $('pantry-edit-id').value = '';
    $('pantry-modal-title').textContent = '添加食品';
    $('pantry-name').value = '';
    $('pantry-qty').value = '1';
    $('pantry-unit').value = '';
    $('pantry-custom-loc').value = '';
    selectedPantryLoc = '冷藏';
    const d = new Date();
    d.setDate(d.getDate() + 3);
    $('pantry-expiry').value = LH.logic.formatLocalDate(d);
    renderPantryFormLocChips();
    openModal('modal-pantry');
  }

  function openEditPantryModal(id) {
    const item = appData.pantryItems.find(function (i) { return i.id === id; });
    if (!item) return;
    $('pantry-edit-id').value = item.id;
    $('pantry-modal-title').textContent = '编辑食品';
    $('pantry-name').value = item.name;
    const parsedQty = LH.logic.parsePantryQuantity(item);
    $('pantry-qty').value = parsedQty.count !== null ? String(parsedQty.count) : (parsedQty.raw || '1');
    $('pantry-unit').value = parsedQty.unit || '';
    $('pantry-expiry').value = item.expiryDate;
    selectedPantryLoc = item.location || '冷藏';
    renderPantryFormLocChips();
    openModal('modal-pantry');
  }

  function renderPantryItemCard(item) {
    const isExp = item.status === 'expired';
    const isSoon = item.status === 'expiring_soon';
    const cls = isExp ? ' expired' : isSoon ? ' soon' : '';
    const badgeCls = isExp ? 'badge-expired' : isSoon ? 'badge-soon' : 'badge-fresh';
    const qtyDisplay = LH.logic.formatPantryQuantity(item);
    const canMinus = LH.logic.canDecrementPantryItem(item);

    return (
      '<div class="card pantry-card' + cls + '">' +
        '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">' +
          '<div style="min-width:0;flex:1;">' +
            '<strong class="pantry-item-name" style="font-size:15.5px;">' + (isExp ? '🚨 ' : '') + esc(item.name) + '</strong>' +
            '<div><span class="pantry-loc-pill">📍 放在：' + esc(item.location) + '</span></div>' +
            '<div class="pantry-qty-row" style="font-size:12.5px;color:' + (isExp ? '#b91c1c' : 'var(--text-secondary)') + ';">' +
              '<span>数量：<strong>' + esc(qtyDisplay) + '</strong></span>' +
              (canMinus ? '<button type="button" class="btn-qty-minus" data-pantry-minus="' + esc(item.id) + '" title="数量减 1" aria-label="数量减 1">－1</button>' : '') +
              '<span>· 到期：' + esc(item.expiryDate) + '</span>' +
            '</div>' +
          '</div>' +
          '<span class="badge ' + badgeCls + '">' + esc(LH.logic.formatExpiryCountdown(item.daysUntilExpiry)) + '</span>' +
        '</div>' +
        '<div class="pantry-actions">' +
          '<button type="button" class="btn btn-success-soft btn-sm" data-pantry-eat="' + esc(item.id) + '">✅ 吃完了</button>' +
          '<button type="button" class="btn btn-danger-soft btn-sm" data-pantry-discard="' + esc(item.id) + '">🗑 丢掉了</button>' +
          '<button type="button" class="btn btn-outline btn-sm" data-pantry-edit="' + esc(item.id) + '">编辑</button>' +
        '</div>' +
      '</div>'
    );
  }

  function renderPantry() {
    const warnDays = LH.logic.clampWarningDays(appData.expiryWarningDays || 3);
    const warnInput = $('pantry-warn-days-input');
    if (document.activeElement !== warnInput) {
      warnInput.value = String(warnDays);
    }
    document.querySelectorAll('[data-warn-preset]').forEach(function (btn) {
      btn.classList.toggle('active', Number(btn.getAttribute('data-warn-preset')) === warnDays);
    });

    const res = LH.logic.evaluatePantryItems(appData.pantryItems, warnDays, undefined, pantrySortBy);

    document.querySelectorAll('[data-pantry-sort]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-pantry-sort') === pantrySortBy);
    });

    $('pantry-mode-priority').textContent = '先吃首页 (' + (res.expired.length + res.expiringSoon.length) + ')';
    $('pantry-mode-all').textContent = '完整库存 (' + res.allSorted.length + ')';
    $('pantry-mode-priority').classList.toggle('active', pantryViewMode === 'priority');
    $('pantry-mode-all').classList.toggle('active', pantryViewMode === 'all');

    const search = ($('pantry-search') && $('pantry-search').value || '').trim();
    const clearBtn = $('btn-clear-pantry-search');
    if (clearBtn) clearBtn.classList.toggle('hidden', !search);

    const summaryEl = $('pantry-search-summary');
    const filterBox = $('pantry-location-filters');
    const listEl = $('pantry-list');

    if (search) {
      filterBox.classList.add('hidden');
      const matches = LH.logic.filterPantryItems(res.allSorted, search);
      if (summaryEl) {
        summaryEl.classList.remove('hidden');
        const previewRows = matches.slice(0, 10).map(function (item) {
          return (
            '<div class="search-hit-row">' +
              '<span class="search-hit-item">' + esc(item.name) + '</span>' +
              '<span>→</span>' +
              '<span class="search-hit-loc">📍 ' + esc(item.location) + '（' + esc(LH.logic.formatExpiryCountdown(item.daysUntilExpiry)) + '）</span>' +
            '</div>'
          );
        }).join('');
        summaryEl.innerHTML =
          '<div class="search-summary-title">🔍 搜索「' + esc(search) + '」找到 ' + matches.length + ' 项（已搜全部库存）：</div>' +
          (matches.length
            ? previewRows + (matches.length > 10 ? '<div class="hint-text">仅展示前 10 条位置索引，下方可查看全部匹配卡片</div>' : '')
            : '<div class="hint-text">没有找到匹配的食品或位置，请换个关键词或点「清除」。</div>');
      }

      if (!matches.length) {
        listEl.innerHTML =
          '<div class="empty-box">' +
            '<div class="empty-title">没有找到匹配「' + esc(search) + '」的食品</div>' +
            '<div class="empty-sub">点上方搜索框旁的「清除」可返回当前列表。</div>' +
          '</div>';
        return;
      }
      listEl.innerHTML = matches.map(renderPantryItemCard).join('');
      return;
    }

    if (summaryEl) {
      summaryEl.classList.add('hidden');
      summaryEl.innerHTML = '';
    }

    if (pantryViewMode === 'all') {
      filterBox.classList.remove('hidden');
      const locs = ['全部'].concat(getAllPantryLocations());
      filterBox.innerHTML = locs.map(function (loc) {
        return (
          '<button type="button" class="chip-btn' + (pantryLocFilter === loc ? ' active' : '') + '" data-pantry-filter="' + esc(loc) + '">' +
            esc(loc) +
          '</button>'
        );
      }).join('');
    } else {
      filterBox.classList.add('hidden');
    }

    if (pantryViewMode === 'priority') {
      if (!res.expired.length && !res.expiringSoon.length) {
        listEl.innerHTML =
          '<div class="empty-box">' +
            '<div class="empty-title">太棒了！目前没有过期或 ' + warnDays + ' 天内到期的食品</div>' +
            '<div class="empty-sub">可在上方选择 1–90 天预警范围，或切换「完整库存」查看所有食品。</div>' +
          '</div>';
        return;
      }
      let html = '';
      if (res.expired.length) {
        html += '<div class="section-label" style="color:#dc2626;">🚨 已过期（' + res.expired.length + ' 项 · 红色标示请尽快处理）</div>';
        html += res.expired.map(renderPantryItemCard).join('');
      }
      if (res.expiringSoon.length) {
        html += '<div class="section-label" style="color:var(--warning);margin-top:8px;">⏰ 快到期（' + warnDays + ' 天内 · ' + res.expiringSoon.length + ' 项）</div>';
        html += res.expiringSoon.map(renderPantryItemCard).join('');
      }
      listEl.innerHTML = html;
      return;
    }

    const filtered = pantryLocFilter === '全部'
      ? res.allSorted
      : res.allSorted.filter(function (i) { return i.location === pantryLocFilter; });

    if (!filtered.length) {
      listEl.innerHTML =
        '<div class="empty-box">' +
          '<div class="empty-title">暂无库存记录</div>' +
          '<div class="empty-sub">点击右上角「＋ 添加」记录冰箱或零食柜里的食品吧。</div>' +
        '</div>';
      return;
    }
    listEl.innerHTML = filtered.map(renderPantryItemCard).join('');
  }

  /* ==================== ③ 家里物品管理（收纳区） ==================== */
  function getAllContainerCategories() {
    return Array.from(
      new Set(LH.logic.DEFAULT_CONTAINER_CATEGORIES.concat(appData.customContainerCategories || []))
    ).filter(function (c) { return c && c !== '箱子'; });
  }

  function getCategoryIcon(cat) {
    if (cat === '储藏室柜子') return '📦';
    if (cat === '衣橱') return '👗';
    if (cat === '柜子') return '🗄️';
    if (cat === '电视柜') return '📺';
    if (cat === '厨房橱柜') return '🍳';
    return '🏷️';
  }

  function renderContainerFormCatChips() {
    const cats = getAllContainerCategories();
    $('container-form-cat-chips').innerHTML = cats.map(function (cat) {
      return (
        '<button type="button" class="chip-btn' + (selectedContainerCat === cat ? ' active' : '') + '" data-container-form-cat="' + esc(cat) + '">' +
          esc(getCategoryIcon(cat) + ' ' + cat) +
        '</button>'
      );
    }).join('');
  }

  function openAddContainerModal() {
    $('container-edit-id').value = '';
    $('container-modal-title').textContent = '新增家里收纳位置';
    $('container-name').value = '';
    $('container-room').value = '';
    $('container-custom-cat').value = '';
    $('container-items-label').textContent = '里面放了什么（支持多个，用顿号、逗号或换行隔开）';
    $('container-items-input').value = '';
    selectedContainerCat = '储藏室柜子';
    renderContainerFormCatChips();
    openModal('modal-container');
  }

  function openEditContainerModal(id) {
    const c = (appData.homeContainers || []).find(function (x) { return x.id === id; });
    if (!c) return;
    $('container-edit-id').value = c.id;
    $('container-modal-title').textContent = '编辑收纳位置';
    $('container-name').value = c.name || '';
    $('container-room').value = c.room || '';
    $('container-custom-cat').value = '';
    $('container-items-label').textContent = '追加更多物品（选填，原清单会保留）';
    $('container-items-input').value = '';
    selectedContainerCat = LH.logic.normalizeContainerCategory(c.category);
    renderContainerFormCatChips();
    openModal('modal-container');
  }

  function renderHomeStorage() {
    const allCats = ['全部'].concat(getAllContainerCategories());
    if (allCats.indexOf(homeCatFilter) === -1) {
      homeCatFilter = '全部';
    }
    $('home-category-filters').innerHTML = allCats.map(function (cat) {
      return (
        '<button type="button" class="chip-btn' + (homeCatFilter === cat ? ' active' : '') + '" data-home-cat-filter="' + esc(cat) + '">' +
          esc(cat) +
        '</button>'
      );
    }).join('');

    document.querySelectorAll('[data-home-sort]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-home-sort') === homeSortBy);
    });

    const search = ($('home-search') && $('home-search').value || '').trim();
    const clearBtn = $('btn-clear-home-search');
    if (clearBtn) clearBtn.classList.toggle('hidden', !search);

    const summaryEl = $('home-search-summary');
    if (search) {
      const hits = LH.logic.findHomeStorageMatches(appData.homeContainers || [], search);
      if (summaryEl) {
        summaryEl.classList.remove('hidden');
        const hitRows = hits.slice(0, 12).map(function (hit) {
          if (hit.type === 'item') {
            return (
              '<div class="search-hit-row">' +
                '<span class="search-hit-item">' + esc(hit.itemName) + '</span>' +
                '<span>→</span>' +
                '<span class="search-hit-loc">📍 放在：' + esc(hit.locationText) + '</span>' +
              '</div>'
            );
          }
          return (
            '<div class="search-hit-row">' +
              '<span class="search-hit-item">' + esc(getCategoryIcon(hit.category) + ' ' + hit.containerName) + '</span>' +
              '<span>→</span>' +
              '<span class="search-hit-loc">📍 ' + esc(hit.locationText) + '（共 ' + hit.itemCount + ' 件）</span>' +
            '</div>'
          );
        }).join('');
        summaryEl.innerHTML =
          '<div class="search-summary-title">🔍 搜索「' + esc(search) + '」找到 ' + hits.length + ' 条位置记录（已搜全部收纳区）：</div>' +
          (hits.length
            ? hitRows + (hits.length > 12 ? '<div class="hint-text">仅展示前 12 条位置索引，下方可查看完整卡片</div>' : '')
            : '<div class="hint-text">没有找到匹配的物品、收纳区或房间，请换个关键词或点「清除」。</div>');
      }
    } else if (summaryEl) {
      summaryEl.classList.add('hidden');
      summaryEl.innerHTML = '';
    }

    const list = LH.logic.filterHomeContainers(
      appData.homeContainers || [],
      search ? '全部' : homeCatFilter,
      search,
      homeSortBy
    );
    const listEl = $('home-containers-list');

    if (!list.length) {
      listEl.innerHTML =
        '<div class="empty-box">' +
          '<div class="empty-title">' + (search ? '没有找到匹配的物品或收纳区' : '还没有家里收纳记录') + '</div>' +
          '<div class="empty-sub">' +
            (search
              ? '点上方搜索框旁的「清除」可返回全部收纳区查看。'
              : '点击右上角「＋ 新增收纳」，建立「储藏室柜子」「电视柜」「厨房橱柜」「衣橱」并把里面的物品列出来！') +
          '</div>' +
        '</div>';
      return;
    }

    listEl.innerHTML = list.map(function (c) {
      const matchedSet = {};
      (c.matchedItemIds || []).forEach(function (id) { matchedSet[id] = true; });
      const itemsHtml = c.items.length
        ? '<div class="storage-items-list">' +
            c.items.map(function (it) {
              return (
                '<span class="storage-item-tag' + (matchedSet[it.id] ? ' matched' : '') + '">' +
                  '<span>' + esc(it.name) + '</span>' +
                  '<button type="button" class="storage-item-del" data-home-item-del="' + esc(c.id + '|' + it.id) + '" title="移出此物品" aria-label="删除' + esc(it.name) + '">×</button>' +
                '</span>'
              );
            }).join('') +
          '</div>'
        : '<div style="font-size:12.5px;color:var(--text-muted);">收纳区里还是空的，在下面直接添加物品吧</div>';

      return (
        '<div class="card container-card">' +
          '<div class="container-head">' +
            '<div style="min-width:0;flex:1;">' +
              '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                '<span class="badge badge-fresh">' + esc(getCategoryIcon(c.category) + ' ' + c.category) + '</span>' +
                '<h3 class="container-title">' + esc(c.name) + '</h3>' +
              '</div>' +
              '<div class="container-sub">' +
                (c.room ? '📍 ' + esc(c.room) + ' · ' : '') +
                '共 ' + c.items.length + ' 件物品' +
              '</div>' +
            '</div>' +
            '<div style="display:flex;gap:6px;flex-shrink:0;">' +
              '<button type="button" class="btn btn-outline btn-xs" data-home-edit="' + esc(c.id) + '">编辑</button>' +
              '<button type="button" class="btn btn-danger-soft btn-xs" data-home-del="' + esc(c.id) + '">删除</button>' +
            '</div>' +
          '</div>' +
          itemsHtml +
          '<form class="inline-add-row" data-home-quick-add="' + esc(c.id) + '">' +
            '<input type="text" class="input" placeholder="添加物品（如：冬天衣服、靴子）" />' +
            '<button type="submit" class="btn btn-secondary btn-sm">＋ 加物品</button>' +
          '</form>' +
        '</div>'
      );
    }).join('');
  }

  /* ==================== ④ 智能开关（Smart Life / 涂鸦 Wi-Fi 控制） ==================== */
  function getTuyaTrialMeta() {
    return LH.logic.normalizeTuyaTrialMeta(appData && appData.tuyaTrialMeta);
  }

  function getTuyaFunctionName() {
    return getTuyaTrialMeta().edgeFunctionName || 'tuya-switch';
  }

  function upsertTuyaRenewalReminder(prev, expiryDateStr, nowISO) {
    const plan = LH.logic.computeReminderFromExpiry(expiryDateStr);
    const meta = LH.logic.normalizeTuyaTrialMeta(prev.tuyaTrialMeta);
    const existingId = meta.renewalReminderId;
    const reminders = prev.reminders || [];
    const existing = existingId
      ? reminders.find(function (r) { return r.id === existingId; })
      : null;

    const targetId = existing ? existing.id : LH.storage.uid('rem');
    const reminderFields = {
      title: '🔔 涂鸦 Smart Life 免费版续期提醒',
      body: '涂鸦免费版（IoT Core）还有约 15 天到期！点下方链接登录 iot.tuya.com → Cloud Services → IoT Core → Extend Trial Period，30 秒免费延长 6 个月。',
      triggerAtISO: plan.reminderTriggerAtISO,
      advanceMinutes: 1440,
      attachmentUrl: 'https://iot.tuya.com/cloud/products',
      completed: false,
      notifiedAdvanceAt: undefined,
      notifiedOnTimeAt: undefined,
      updatedAt: nowISO
    };

    const nextReminders = existing
      ? reminders.map(function (r) {
          return r.id === targetId ? Object.assign({}, r, reminderFields) : r;
        })
      : [Object.assign({ id: targetId, createdAt: nowISO }, reminderFields)].concat(reminders);

    return {
      renewalReminderId: targetId,
      reminderDate: plan.reminderDate,
      reminders: nextReminders
    };
  }

  function applyTuyaTrialExpiry(expiryDateStr, isMarkRenewedToday) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(expiryDateStr || ''))) {
      showToast('请选择有效的过期日期');
      return;
    }
    const nowISO = new Date().toISOString();
    let savedRemDate = '';

    mutateData(function (prev) {
      const remRes = upsertTuyaRenewalReminder(prev, expiryDateStr, nowISO);
      savedRemDate = remRes.reminderDate;
      const prevMeta = LH.logic.normalizeTuyaTrialMeta(prev.tuyaTrialMeta);
      return Object.assign({}, prev, {
        tuyaTrialMeta: Object.assign({}, prevMeta, {
          trialExpiryDate: expiryDateStr,
          renewalReminderId: remRes.renewalReminderId,
          updatedAt: nowISO
        }),
        reminders: remRes.reminders
      });
    });

    tuyaTrialHighlighted = false;
    const expiryInput = $('tuya-trial-expiry');
    if (expiryInput) expiryInput.value = expiryDateStr;

    showToast(
      (isMarkRenewedToday ? '已登记今日开通/续期（+6 个月），' : '已保存涂鸦到期日，') +
      '将在 ' + savedRemDate + ' 自动提醒你续期'
    );
  }

  function renderSwitchDpChips() {
    const curVal = ($('switch-dp-code').value || '').trim();
    $('switch-dp-chips').innerHTML = LH.logic.SWITCH_DP_PRESETS.map(function (item) {
      return (
        '<button type="button" class="chip-btn' + (curVal === item.code ? ' active' : '') + '" data-switch-dp="' + esc(item.code) + '">' +
          esc(item.label) +
        '</button>'
      );
    }).join('');
  }

  function openAddSwitchModal() {
    $('switch-edit-id').value = '';
    $('switch-modal-title').textContent = '添加 Wi-Fi 开关';
    $('switch-name').value = '';
    $('switch-room').value = '';
    $('switch-device-id').value = '';
    $('switch-dp-code').value = 'switch_1';
    renderSwitchDpChips();
    openModal('modal-switch');
  }

  function openEditSwitchModal(id) {
    const sw = (appData.smartSwitches || []).find(function (s) { return s.id === id; });
    if (!sw) return;
    $('switch-edit-id').value = sw.id;
    $('switch-modal-title').textContent = '编辑 Wi-Fi 开关';
    $('switch-name').value = sw.name || '';
    $('switch-room').value = sw.room || '';
    $('switch-device-id').value = sw.deviceId || '';
    $('switch-dp-code').value = sw.dpCode || 'switch_1';
    renderSwitchDpChips();
    openModal('modal-switch');
  }

  function openTuyaSetupModal() {
    const meta = getTuyaTrialMeta();
    $('tuya-fn-name').value = meta.edgeFunctionName || 'tuya-switch';
    $('tuya-trial-expiry').value = meta.trialExpiryDate || '';
    const pingBox = $('tuya-ping-result');
    pingBox.classList.add('hidden');
    pingBox.textContent = '';
    openModal('modal-tuya-setup');
  }

  function renderSwitches() {
    if (!appData) return;
    const switches = appData.smartSwitches || [];
    const syncStatus = LH.sync.getStatus();
    const isSignedIn = Boolean(syncStatus && syncStatus.email);
    const meta = getTuyaTrialMeta();

    $('switch-auth-banner').classList.toggle('hidden', isSignedIn);

    const connEl = $('switch-conn-status');
    if (!isSignedIn) {
      connEl.textContent = '🔒 未登录云端账号（可先本地添加/整理开关，登录后即可远程控制）';
    } else if (!syncStatus.isOnline) {
      connEl.textContent = '📶 当前离线（联网后即可控制 Wi-Fi 开关）';
    } else {
      connEl.textContent = '🟢 云端就绪（函数：' + meta.edgeFunctionName + ' · 共 ' + switches.length + ' 个开关）';
    }

    const trial = LH.logic.evaluateTuyaTrialStatus(meta.trialExpiryDate);
    const trialBar = $('tuya-trial-bar');
    const stateCls = (trial.status === 'expired' || tuyaTrialHighlighted)
      ? ' expired'
      : (trial.status === 'renew_soon' ? ' renew-soon' : (trial.status === 'ok' ? ' ok' : ''));
    trialBar.className = 'tuya-trial-bar' + stateCls;

    $('tuya-trial-text').textContent = trial.hasDate
      ? ('📅 ' + trial.label + '（到期日：' + meta.trialExpiryDate + '）')
      : ('📅 涂鸦每 6 个月需免费延期：' + trial.label);
    $('btn-tuya-quick-renew').textContent = trial.hasDate ? '✅ 我刚续期了(+6月)' : '⏰ 设5.5月提醒';

    const roomSet = new Set();
    switches.forEach(function (s) {
      const r = String(s.room || '').trim();
      if (r) roomSet.add(r);
    });
    const rooms = Array.from(roomSet);
    if (switchRoomFilter !== '全部' && rooms.indexOf(switchRoomFilter) === -1) {
      switchRoomFilter = '全部';
    }

    const roomBox = $('switch-room-filters');
    if (rooms.length) {
      roomBox.classList.remove('hidden');
      roomBox.innerHTML = ['全部'].concat(rooms).map(function (r) {
        return (
          '<button type="button" class="chip-btn' + (switchRoomFilter === r ? ' active' : '') + '" data-switch-room="' + esc(r) + '">' +
            esc(r) +
          '</button>'
        );
      }).join('');
    } else {
      roomBox.classList.add('hidden');
      roomBox.innerHTML = '';
    }

    const q = ($('switch-search').value || '').trim().toLowerCase();
    const filtered = switches.filter(function (s) {
      if (switchRoomFilter !== '全部' && String(s.room || '').trim() !== switchRoomFilter) return false;
      if (!q) return true;
      return (
        String(s.name || '').toLowerCase().indexOf(q) !== -1 ||
        String(s.room || '').toLowerCase().indexOf(q) !== -1 ||
        String(s.deviceId || '').toLowerCase().indexOf(q) !== -1 ||
        String(s.dpCode || '').toLowerCase().indexOf(q) !== -1
      );
    });

    const listEl = $('switches-list');
    if (!filtered.length) {
      listEl.innerHTML =
        '<div class="empty-box">' +
          '<div class="empty-title">' + (switches.length ? '没有找到匹配的开关' : '还没有添加 Smart Life 开关') + '</div>' +
          '<div class="empty-sub">' +
            (switches.length
              ? '试试其他关键词或切换「全部」房间查看。'
              : '完成一次性绑定后，点上方「🔍 自动同步设备」即可导入 Smart Life 开关，也可点右上角「＋ 添加开关」手动添加！') +
          '</div>' +
        '</div>';
      return;
    }

    listEl.innerHTML = filtered.map(function (sw) {
      const isBusy = Boolean(busySwitchIds[sw.id]);
      const isOn = sw.lastState === true;
      const isOff = sw.lastState === false;
      const dotCls = isOn ? 'on' : (isOff ? 'off' : 'unknown');
      const btnCls = isBusy ? 'is-busy' : (isOn ? 'is-on' : 'is-off');

      let btnMainText = '⚡ 点此开启';
      let btnSubText = '状态待刷新';
      if (isBusy) {
        btnMainText = '切换中...';
        btnSubText = '请稍候';
      } else if (isOn) {
        btnMainText = '💡 已开启';
        btnSubText = '点击关闭';
      } else if (isOff) {
        btnMainText = '⭘ 已关闭';
        btnSubText = '点击开启';
      }

      const onlineBadge = sw.online === false
        ? '<span class="badge badge-expired">离线</span>'
        : (sw.online === true ? '<span class="badge badge-fresh">在线</span>' : '');

      const checkedStr = sw.lastCheckedAt
        ? ('更新：' + new Date(sw.lastCheckedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
        : '尚未同步实时状态';

      return (
        '<div class="card switch-card' + (isOn ? ' is-on-card' : '') + '">' +
          '<div class="switch-main-row">' +
            '<div class="switch-left">' +
              '<span class="switch-power-dot ' + dotCls + '" aria-hidden="true"></span>' +
              '<div class="switch-info">' +
                '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                  '<h3 class="switch-title">' + esc(sw.name) + '</h3>' +
                  onlineBadge +
                '</div>' +
                '<div class="switch-meta">' +
                  (sw.room ? '<span>📍 ' + esc(sw.room) + '</span>' : '') +
                  '<span>DP: ' + esc(sw.dpCode || 'switch_1') + '</span>' +
                  '<span>ID: ' + esc(sw.deviceId) + '</span>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<button type="button" class="switch-toggle-btn ' + btnCls + '" data-switch-toggle="' + esc(sw.id) + '"' + (isBusy ? ' disabled' : '') + '>' +
              '<span>' + btnMainText + '</span>' +
              '<small>' + btnSubText + '</small>' +
            '</button>' +
          '</div>' +
          '<div class="switch-card-footer">' +
            '<span>' + esc(checkedStr) + '</span>' +
            '<div style="display:flex;gap:6px;">' +
              '<button type="button" class="btn btn-outline btn-xs" data-switch-edit="' + esc(sw.id) + '">✏ 编辑</button>' +
              '<button type="button" class="btn btn-danger-soft btn-xs" data-switch-del="' + esc(sw.id) + '">删除</button>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  }

  async function handleToggleSwitch(switchId) {
    const sw = (appData.smartSwitches || []).find(function (s) { return s.id === switchId; });
    if (!sw || busySwitchIds[switchId]) return;

    const targetVal = sw.lastState === true ? false : true;
    busySwitchIds[switchId] = true;
    renderSwitches();

    try {
      await LH.sync.callEdgeFunction(getTuyaFunctionName(), {
        action: 'toggle',
        deviceId: sw.deviceId,
        code: sw.dpCode || 'switch_1',
        value: targetVal
      });

      const nowISO = new Date().toISOString();
      mutateData(function (prev) {
        return Object.assign({}, prev, {
          smartSwitches: (prev.smartSwitches || []).map(function (item) {
            if (item.id !== switchId) return item;
            return Object.assign({}, item, {
              lastState: targetVal,
              online: true,
              lastCheckedAt: nowISO,
              updatedAt: nowISO
            });
          })
        });
      });
      tuyaTrialHighlighted = false;
      showToast((targetVal ? '已开启「' : '已关闭「') + sw.name + '」');
    } catch (err) {
      const msg = (err && err.message) || '操作开关失败';
      if (msg.indexOf('试用已到期') !== -1 || msg.indexOf('28841002') !== -1) {
        tuyaTrialHighlighted = true;
      }
      showToast(msg);
    } finally {
      delete busySwitchIds[switchId];
      renderSwitches();
    }
  }

  async function handleRefreshSwitches() {
    const switches = appData.smartSwitches || [];
    if (!switches.length) {
      return showToast('请先点「🔍 自动同步设备」或手动添加开关');
    }
    const uniqueIds = Array.from(new Set(switches.map(function (s) { return s.deviceId; }).filter(Boolean)));
    try {
      showToast('正在刷新开关状态...');
      const res = await LH.sync.callEdgeFunction(getTuyaFunctionName(), {
        action: 'status',
        deviceIds: uniqueIds,
        includeDetails: true
      });
      const devMap = (res && res.devices) || {};
      const nowISO = new Date().toISOString();

      mutateData(function (prev) {
        return Object.assign({}, prev, {
          smartSwitches: (prev.smartSwitches || []).map(function (s) {
            const devInfo = devMap[s.deviceId];
            if (!devInfo) return s;
            const dp = (devInfo.switches || []).find(function (x) {
              return x.code === (s.dpCode || 'switch_1');
            });
            return Object.assign({}, s, {
              lastState: dp ? dp.value : s.lastState,
              online: typeof devInfo.online === 'boolean' ? devInfo.online : s.online,
              lastCheckedAt: nowISO,
              updatedAt: nowISO
            });
          })
        });
      });
      tuyaTrialHighlighted = false;
      showToast('开关实时状态已更新');
    } catch (err) {
      const msg = (err && err.message) || '刷新状态失败';
      if (msg.indexOf('试用已到期') !== -1 || msg.indexOf('28841002') !== -1) {
        tuyaTrialHighlighted = true;
        renderSwitches();
      }
      showToast(msg);
    }
  }

  async function handleDiscoverDevices() {
    try {
      showToast('正在从涂鸦 / Smart Life 同步设备...');
      const res = await LH.sync.callEdgeFunction(getTuyaFunctionName(), { action: 'discover' });
      const remoteDevices = Array.isArray(res && res.devices) ? res.devices : [];
      if (!remoteDevices.length) {
        return showToast('暂未查到设备，请确认涂鸦项目已关联 Smart Life App 且数据中心选对');
      }

      const nowISO = new Date().toISOString();
      let importedCount = 0;
      let updatedCount = 0;

      mutateData(function (prev) {
        const current = (prev.smartSwitches || []).slice();

        remoteDevices.forEach(function (dev) {
          const dps = Array.isArray(dev.switches) ? dev.switches : [];
          dps.forEach(function (dp) {
            const matchIdx = current.findIndex(function (s) {
              return s.deviceId === dev.deviceId && (s.dpCode || 'switch_1') === dp.code;
            });
            if (matchIdx !== -1) {
              current[matchIdx] = Object.assign({}, current[matchIdx], {
                lastState: dp.value,
                online: dev.online,
                lastCheckedAt: nowISO,
                updatedAt: nowISO
              });
              updatedCount += 1;
            } else {
              const displayName = dps.length > 1 ? (dev.name + ' (' + dp.code + ')') : dev.name;
              current.unshift({
                id: LH.storage.uid('sw'),
                name: displayName,
                room: '',
                deviceId: dev.deviceId,
                dpCode: dp.code,
                lastState: dp.value,
                online: dev.online,
                lastCheckedAt: nowISO,
                createdAt: nowISO,
                updatedAt: nowISO
              });
              importedCount += 1;
            }
          });
        });

        return Object.assign({}, prev, { smartSwitches: current });
      });

      tuyaTrialHighlighted = false;
      if (importedCount === 0 && updatedCount === 0) {
        showToast('已联网，但设备里暂未找到可控制的 switch 开关按键（可尝试手动添加）');
      } else {
        showToast('同步完成：新增 ' + importedCount + ' 个，更新 ' + updatedCount + ' 个开关');
      }
    } catch (err) {
      const msg = (err && err.message) || '同步设备失败';
      if (msg.indexOf('试用已到期') !== -1 || msg.indexOf('28841002') !== -1) {
        tuyaTrialHighlighted = true;
        renderSwitches();
      }
      showToast(msg);
    }
  }

  async function handlePingTuya() {
    const fnInputVal = ($('tuya-fn-name').value || '').trim() || 'tuya-switch';
    const currentMeta = getTuyaTrialMeta();
    if (fnInputVal !== currentMeta.edgeFunctionName) {
      const nowISO = new Date().toISOString();
      mutateData(function (prev) {
        return Object.assign({}, prev, {
          tuyaTrialMeta: Object.assign({}, LH.logic.normalizeTuyaTrialMeta(prev.tuyaTrialMeta), {
            edgeFunctionName: fnInputVal,
            updatedAt: nowISO
          })
        });
      });
    }

    const box = $('tuya-ping-result');
    box.classList.remove('hidden');
    box.style.background = 'var(--subtle)';
    box.style.color = 'var(--text-secondary)';
    box.style.border = '1px solid var(--border)';
    box.textContent = '⏳ 正在测试 Supabase 函数与涂鸦云连接...';

    try {
      const res = await LH.sync.callEdgeFunction(fnInputVal, { action: 'ping' });
      box.style.background = 'var(--success-soft)';
      box.style.color = 'var(--success)';
      box.style.border = '1px solid #a9d6bc';
      box.textContent =
        '✅ 云端连接成功！数据中心：' + (res.baseUrl || '-') +
        (res.userEmail ? (' · 当前登录：' + res.userEmail) : '');
    } catch (err) {
      box.style.background = 'var(--danger-soft)';
      box.style.color = 'var(--danger)';
      box.style.border = '1px solid #f5b7b1';
      box.textContent = '❌ ' + ((err && err.message) || '测试连接失败');
    }
  }

  /* ==================== ⑤ 自订提醒：响铃 + 页面弹窗 + SW 通知 + Google 日历（无 .ics） ==================== */
  function unlockAudioContext() {
    try {
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) {
      // ignore
    }
  }

  function playChimeOnce() {
    try {
      unlockAudioContext();
      if (!audioCtx) return;
      const now = audioCtx.currentTime;
      [660, 880, 1046].forEach(function (freq, idx) {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.16);
        gain.gain.setValueAtTime(0.001, now + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.28, now + idx * 0.16 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.38);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.16);
        osc.stop(now + idx * 0.16 + 0.4);
      });
    } catch (e) {
      // ignore audio blocks
    }
  }

  function startAlarmSoundLoop() {
    stopAlarmSoundLoop();
    playChimeOnce();
    if (navigator.vibrate) {
      try { navigator.vibrate([250, 120, 250, 120, 250]); } catch (e) {}
    }
    alarmLoopTimer = setInterval(function () {
      playChimeOnce();
      if (navigator.vibrate) {
        try { navigator.vibrate([250, 120, 250]); } catch (e) {}
      }
    }, 3000);
  }

  function stopAlarmSoundLoop() {
    if (alarmLoopTimer) {
      clearInterval(alarmLoopTimer);
      alarmLoopTimer = null;
    }
    if (navigator.vibrate) {
      try { navigator.vibrate(0); } catch (e) {}
    }
  }

  function showSystemNotification(title, body, reminderId) {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const options = {
      body: body || '你有一条提醒时间到了',
      icon: './icons/icon-192.png?v=2',
      badge: './icons/icon-192.png?v=2',
      vibrate: [250, 120, 250, 120, 250],
      tag: 'lh-rem-' + (reminderId || 'test'),
      renotify: true,
      requireInteraction: true,
      data: { reminderId: reminderId || '' }
    };

    if (swRegistration && typeof swRegistration.showNotification === 'function') {
      swRegistration.showNotification(title, options).catch(function () {
        try { new Notification(title, options); } catch (e) {}
      });
    } else if ('serviceWorker' in navigator && navigator.serviceWorker.ready) {
      navigator.serviceWorker.ready
        .then(function (reg) {
          if (reg && typeof reg.showNotification === 'function') {
            return reg.showNotification(title, options);
          }
          new Notification(title, options);
        })
        .catch(function () {
          try { new Notification(title, options); } catch (e) {}
        });
    } else {
      try { new Notification(title, options); } catch (e) {}
    }
  }

  function showAlarmPopout(rem, isAdvance, isTest) {
    activeAlarmReminderId = isTest ? null : rem.id;
    $('alarm-pop-heading').textContent = isTest
      ? '测试响铃与弹窗成功！'
      : (isAdvance ? '提前提醒时间到！' : '提醒时间到！');

    const safeUrl = rem.attachmentUrl
      ? (/^https?:\/\//i.test(rem.attachmentUrl) ? rem.attachmentUrl : 'https://' + rem.attachmentUrl)
      : '';

    $('alarm-pop-body').innerHTML =
      '<h3 style="margin:0;font-size:18px;">' + esc(rem.title) + '</h3>' +
      (rem.body ? '<div class="card" style="background:var(--subtle);box-shadow:none;">' + esc(rem.body).replace(/\n/g, '<br>') + '</div>' : '') +
      (rem.attachmentImageUri ? '<img src="' + esc(rem.attachmentImageUri) + '" class="preview-img" alt="提醒截图" />' : '') +
      (safeUrl ? '<a class="btn btn-secondary btn-block" href="' + esc(safeUrl) + '" target="_blank" rel="noopener">🔗 打开附带链接</a>' : '') +
      (isTest
        ? '<button type="button" class="btn btn-primary btn-block" id="btn-alarm-dismiss">知道了，停止响铃</button>'
        : '<div class="row-2">' +
            '<button type="button" class="btn btn-outline" id="btn-alarm-snooze">⏰ 5 分钟后再响</button>' +
            '<button type="button" class="btn btn-primary" id="btn-alarm-complete">✅ 知道了 / 完成</button>' +
          '</div>');

    openModal('modal-alarm-popout');
    startAlarmSoundLoop();
  }

  function fireReminderAlert(rem, isAdvance) {
    const prefix = isAdvance ? '【提前提醒】' : '⏰ ';
    showSystemNotification(prefix + rem.title, rem.body || '牛牛生活小管家提醒你', rem.id);
    showAlarmPopout(rem, isAdvance, false);
  }

  function checkDueReminders() {
    if (!appData || !Array.isArray(appData.reminders)) return;
    const nowMs = Date.now();
    let changed = false;

    const nextReminders = appData.reminders.map(function (rem) {
      if (rem.completed) return rem;
      const triggerMs = new Date(rem.triggerAtISO).getTime();
      if (!Number.isFinite(triggerMs)) return rem;

      let updated = rem;
      const advMin = Number(rem.advanceMinutes) || 0;
      if (advMin > 0 && !rem.notifiedAdvanceAt) {
        const advMs = triggerMs - advMin * 60 * 1000;
        if (nowMs >= advMs && nowMs < triggerMs && nowMs - advMs < 12 * 3600 * 1000) {
          fireReminderAlert(rem, true);
          updated = Object.assign({}, updated, { notifiedAdvanceAt: new Date().toISOString() });
          changed = true;
        }
      }

      if (!updated.notifiedOnTimeAt && nowMs >= triggerMs && nowMs - triggerMs < 12 * 3600 * 1000) {
        fireReminderAlert(updated, false);
        updated = Object.assign({}, updated, { notifiedOnTimeAt: new Date().toISOString() });
        changed = true;
      }

      return updated;
    });

    if (changed) {
      appData = Object.assign({}, appData, { reminders: nextReminders });
      LH.storage.saveData(appData);
      renderReminders();
    }
  }

  function renderAdvanceChips() {
    $('rem-advance-chips').innerHTML = ADVANCE_OPTIONS.map(function (opt) {
      return (
        '<button type="button" class="chip-btn' + (selectedAdvanceMin === opt.minutes ? ' active' : '') + '" data-rem-adv="' + opt.minutes + '">' +
          esc(opt.label) +
        '</button>'
      );
    }).join('');
  }

  function formatDisplayDateTime(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return y + '-' + m + '-' + day + ' (' + weekDays[d.getDay()] + ') ' + hh + ':' + mm;
  }

  function openAddReminderModal() {
    $('rem-edit-id').value = '';
    $('reminder-modal-title').textContent = '新建自订提醒';
    $('rem-title').value = '';
    $('rem-body').value = '';
    const d = new Date(Date.now() + 5 * 60 * 1000);
    d.setSeconds(0, 0);
    $('rem-date').value = LH.logic.formatLocalDate(d);
    $('rem-time').value = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    $('rem-url').value = '';
    selectedAdvanceMin = 0;
    remImageDataUrl = '';
    $('rem-image-preview').classList.add('hidden');
    $('btn-rem-remove-img').classList.add('hidden');
    renderAdvanceChips();
    openModal('modal-reminder');
  }

  function openEditReminderModal(id) {
    const rem = appData.reminders.find(function (r) { return r.id === id; });
    if (!rem) return;
    closeModal('modal-reminder-detail');
    $('rem-edit-id').value = rem.id;
    $('reminder-modal-title').textContent = '编辑自订提醒';
    $('rem-title').value = rem.title || '';
    $('rem-body').value = rem.body || '';
    const d = new Date(rem.triggerAtISO);
    $('rem-date').value = LH.logic.formatLocalDate(d);
    $('rem-time').value = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    $('rem-url').value = rem.attachmentUrl || '';
    selectedAdvanceMin = Number(rem.advanceMinutes) || 0;
    remImageDataUrl = rem.attachmentImageUri || '';
    if (remImageDataUrl) {
      $('rem-image-preview').src = remImageDataUrl;
      $('rem-image-preview').classList.remove('hidden');
      $('btn-rem-remove-img').classList.remove('hidden');
    } else {
      $('rem-image-preview').classList.add('hidden');
      $('btn-rem-remove-img').classList.add('hidden');
    }
    renderAdvanceChips();
    openModal('modal-reminder');
  }

  function openReminderDetail(id) {
    const rem = appData.reminders.find(function (r) { return r.id === id; });
    if (!rem) return;
    const gCalUrl = LH.logic.buildGoogleCalendarUrl(rem);
    const safeUrl = rem.attachmentUrl
      ? (/^https?:\/\//i.test(rem.attachmentUrl) ? rem.attachmentUrl : 'https://' + rem.attachmentUrl)
      : '';

    $('rem-detail-body').innerHTML =
      '<h3 style="margin:0;font-size:18px;">' + esc(rem.title) + '</h3>' +
      '<div style="font-size:13.5px;font-weight:700;color:var(--primary);">🕒 ' + esc(formatDisplayDateTime(rem.triggerAtISO)) +
        (rem.advanceMinutes > 0 ? '（含提前 ' + rem.advanceMinutes + ' 分钟提醒）' : '') +
      '</div>' +
      (rem.body ? '<div class="card" style="background:var(--subtle);box-shadow:none;">' + esc(rem.body).replace(/\n/g, '<br>') + '</div>' : '') +
      (rem.attachmentImageUri ? '<img src="' + esc(rem.attachmentImageUri) + '" class="preview-img" alt="提醒截图" />' : '') +
      (safeUrl ? '<a class="btn btn-secondary btn-block" href="' + esc(safeUrl) + '" target="_blank" rel="noopener">🔗 打开附带链接</a>' : '') +
      '<a class="btn btn-secondary btn-block" href="' + esc(gCalUrl) + '" target="_blank" rel="noopener">🗓 加到 Google 日历（锁屏离线准时响）</a>' +
      '<div class="row-2">' +
        '<button type="button" class="btn btn-outline btn-sm" data-rem-edit="' + esc(rem.id) + '">✏ 修改时间/内容</button>' +
        '<button type="button" class="btn btn-danger btn-sm" data-rem-del="' + esc(rem.id) + '">删除提醒</button>' +
      '</div>';
    openModal('modal-reminder-detail');
  }

  function renderReminders() {
    const notifBtn = $('btn-req-web-notif');
    const permText = $('reminder-perm-text');
    const perm = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';

    if (perm === 'granted') {
      notifBtn.classList.add('hidden');
      permText.textContent = '🔔 通知权限已开启：到点会自动响铃 + 弹窗 + 手机通知（App 完全划掉时可用各条的 Google 日历兜底）。';
    } else if (perm === 'denied') {
      notifBtn.classList.remove('hidden');
      notifBtn.textContent = '权限被拒（去浏览器设置开启）';
      permText.textContent = '⚠️ 未开启手机通知权限，系统通知不会弹出（仅 App 打开时能页面响铃弹窗）。';
    } else if (perm === 'unsupported') {
      notifBtn.classList.add('hidden');
      permText.textContent = '🔔 到点支持页面响铃弹窗；如关闭网页需要锁屏通知，可点每条的「🗓 Google 日历」。';
    } else {
      notifBtn.classList.remove('hidden');
      notifBtn.textContent = '开启通知权限';
      permText.textContent = '⚠️ 尚未开启手机通知权限：请点下方开启权限并测试响铃弹窗。';
    }

    const sorted = (appData.reminders || []).slice().sort(function (a, b) {
      if (Boolean(a.completed) !== Boolean(b.completed)) return a.completed ? 1 : -1;
      return new Date(a.triggerAtISO).getTime() - new Date(b.triggerAtISO).getTime();
    });

    $('reminders-count-text').textContent = '共 ' + sorted.length + ' 条自订提醒';

    const listEl = $('reminders-list');
    if (!sorted.length) {
      listEl.innerHTML =
        '<div class="empty-box">' +
          '<div class="empty-title">还没有自订提醒</div>' +
          '<div class="empty-sub">到点自动响铃 + 页面弹窗 + 手机通知；也可一键加入 Google 日历实现关掉网页后的锁屏闹钟。</div>' +
        '</div>';
      return;
    }

    listEl.innerHTML = sorted.map(function (rem) {
      const gCalUrl = LH.logic.buildGoogleCalendarUrl(rem);
      const hasAttach = [rem.attachmentImageUri ? '截图' : '', rem.attachmentUrl ? '链接' : ''].filter(Boolean).join(' + ');
      let statusBadge = '<span class="badge badge-soon">待响铃</span>';
      if (rem.completed) {
        statusBadge = '<span class="badge badge-fresh">已完成</span>';
      } else if (rem.notifiedOnTimeAt) {
        statusBadge = '<span class="badge badge-fresh">已提醒</span>';
      } else if (perm !== 'granted') {
        statusBadge = '<span class="badge badge-expired">仅页内响铃</span>';
      }

      return (
        '<div class="card reminder-card' + (rem.completed ? ' completed' : '') + '" data-rem-open="' + esc(rem.id) + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
            '<strong class="rem-title" style="font-size:15.5px;">' + esc(rem.title) + '</strong>' +
            statusBadge +
          '</div>' +
          (rem.body ? '<div style="font-size:13px;color:var(--text-secondary);">' + esc(rem.body) + '</div>' : '') +
          '<div style="font-size:12.5px;font-weight:700;color:var(--primary);">🕒 ' + esc(formatDisplayDateTime(rem.triggerAtISO)) +
            (rem.advanceMinutes > 0 ? ' · 提前' + rem.advanceMinutes + '分' : '') +
          '</div>' +
          (hasAttach ? '<div style="font-size:12px;color:var(--text-muted);">📎 已附带：' + esc(hasAttach) + '</div>' : '') +
          '<div class="rem-actions">' +
            '<a class="btn btn-secondary btn-xs" href="' + esc(gCalUrl) + '" target="_blank" rel="noopener" onclick="event.stopPropagation()">🗓 Google 日历</a>' +
            '<button type="button" class="btn btn-outline btn-xs" data-rem-toggle="' + esc(rem.id) + '">' + (rem.completed ? '↩ 恢复' : '✅ 完成') + '</button>' +
            '<button type="button" class="btn btn-outline btn-xs" data-rem-edit="' + esc(rem.id) + '">✏ 编辑</button>' +
            '<button type="button" class="btn btn-danger-soft btn-xs" data-rem-del="' + esc(rem.id) + '">删除</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  }

  /* ==================== 同步状态渲染 ==================== */
  function renderSyncStatus(status) {
    const pill = $('sync-status-pill');
    let label = '本地离线模式';
    let cls = 'sync-pill';

    if (!status.isOnline && status.mode === 'offline_pending') {
      label = '离线待同步';
      cls += ' pending';
    } else if (!status.isOnline) {
      label = '离线可用';
    } else if (status.mode === 'syncing') {
      label = '同步中...';
      cls += ' syncing';
    } else if (status.mode === 'synced') {
      label = '已云端同步';
      cls += ' synced';
    } else if (status.mode === 'offline_pending') {
      label = '有待同步变更';
      cls += ' pending';
    } else if (status.mode === 'auth_required') {
      label = '云端未登录';
      cls += ' pending';
    } else if (status.mode === 'error') {
      label = '同步出错';
      cls += ' error';
    }

    pill.textContent = label;
    pill.className = cls;

    const detailBox = $('sync-detail-box');
    if (detailBox) {
      detailBox.innerHTML =
        '<div><strong>状态：</strong>' + esc(label) + '</div>' +
        '<div style="font-size:12.5px;color:var(--text-secondary);margin-top:4px;">网络：' + (status.isOnline ? '在线' : '离线（所有数据照常秒存本机）') + '</div>' +
        (status.email ? '<div style="font-size:12.5px;color:var(--text-secondary);">账号：' + esc(status.email) + '</div>' : '') +
        (status.lastSyncedAt ? '<div style="font-size:12.5px;color:var(--text-secondary);">上次同步：' + esc(new Date(status.lastSyncedAt).toLocaleString()) + '</div>' : '') +
        (status.hasPendingChanges ? '<div style="font-size:12.5px;color:var(--warning);font-weight:700;margin-top:4px;">有尚未上传的离线修改，恢复联网后会自动合并同步。</div>' : '') +
        (status.errorMessage ? '<div style="font-size:12.5px;color:var(--danger);margin-top:4px;">错误：' + esc(status.errorMessage) + '</div>' : '');
    }

    const loggedIn = Boolean(status.email);
    $('sync-auth-logged-in').classList.toggle('hidden', !loggedIn);
    $('sync-auth-logged-out').classList.toggle('hidden', loggedIn);
    renderSwitches();
  }

  function renderAll() {
    renderCompare();
    renderPantry();
    renderHomeStorage();
    renderSwitches();
    renderReminders();
  }

  /* ==================== 事件绑定 ==================== */
  function bindEvents() {
    document.addEventListener('pointerdown', unlockAudioContext, { once: true });

    document.querySelectorAll('.nav-tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-tab'));
      });
    });

    document.querySelectorAll('[data-close]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeModal(btn.getAttribute('data-close'));
      });
    });
    document.querySelectorAll('.modal-backdrop').forEach(function (bg) {
      bg.addEventListener('click', function (e) {
        if (e.target === bg && bg.id !== 'modal-alarm-popout') {
          bg.classList.remove('open');
        }
      });
    });

    // ① 购物比价事件
    $('btn-toggle-more-rates').addEventListener('click', function () {
      moreRatesOpen = !moreRatesOpen;
      $('more-rates-grid').classList.toggle('hidden', !moreRatesOpen);
    });

    $('rate-myr-input').addEventListener('input', function () {
      const val = Number($('rate-myr-input').value);
      if (Number.isFinite(val) && val > 0) {
        mutateData(function (prev) {
          const nextRates = Object.assign({}, prev.exchangeRates, { MYR: val });
          return Object.assign({}, prev, {
            exchangeRateRmPerSgd: val,
            exchangeRates: nextRates
          });
        });
      }
    });

    document.querySelectorAll('[data-rate-cur]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        const cur = inp.getAttribute('data-rate-cur');
        const val = Number(inp.value);
        if (Number.isFinite(val) && val > 0) {
          mutateData(function (prev) {
            const nextRates = Object.assign({}, prev.exchangeRates);
            nextRates[cur] = val;
            return Object.assign({}, prev, { exchangeRates: nextRates });
          });
        }
      });
    });

    $('compare-search').addEventListener('input', renderCompare);
    $('btn-open-add-price').addEventListener('click', function () {
      openAddPriceModal();
    });
    $('price-custom-region').addEventListener('input', renderCustomRegionChips);

    $('price-form').addEventListener('submit', function (e) {
      e.preventDefault();
      const editId = $('price-edit-id').value;
      const productName = $('price-product').value.trim();
      const storeName = $('price-store').value.trim();
      const price = Number($('price-amount').value);
      const quantity = Number($('price-qty').value);
      const resolvedRegion = regionMode === '其他' ? $('price-custom-region').value.trim() : regionMode;
      const modalRate = Number($('modal-rate-input').value);
      const otherLabel = $('other-currency-label').value.trim() || 'Other';

      if (!productName) return showToast('请填写商品名');
      if (regionMode === '其他' && !resolvedRegion) return showToast('请填写其他地点名称');
      if (!Number.isFinite(price) || price <= 0) return showToast('请输入大于 0 的价格');
      if (selectedCurrency !== 'SGD' && (!Number.isFinite(modalRate) || modalRate <= 0)) {
        return showToast('请输入大于 0 的汇率');
      }
      if (!Number.isFinite(quantity) || quantity <= 0) return showToast('请输入大于 0 的数量');
      if (!storeName) return showToast('请填写店名');

      const nowISO = new Date().toISOString();
      const todayStr = LH.logic.formatLocalDate(new Date());

      mutateData(function (prev) {
        const nextCustomRegions =
          regionMode === '其他' && resolvedRegion && prev.customRegions.indexOf(resolvedRegion) === -1
            ? prev.customRegions.concat([resolvedRegion])
            : prev.customRegions;

        const nextRates = Object.assign({}, prev.exchangeRates);
        if (selectedCurrency !== 'SGD') {
          nextRates[selectedCurrency] = modalRate;
        }

        const nextRecords = editId
          ? prev.priceRecords.map(function (r) {
              if (r.id !== editId) return r;
              return Object.assign({}, r, {
                productName: productName,
                spec: '',
                price: price,
                currency: selectedCurrency,
                customCurrencyLabel: selectedCurrency === 'OTHER' ? otherLabel : undefined,
                customExchangeRatePerSgd: selectedCurrency === 'OTHER' ? modalRate : undefined,
                quantity: quantity,
                unit: selectedUnit,
                region: resolvedRegion,
                storeName: storeName,
                branchName: undefined,
                updatedAt: nowISO
              });
            })
          : [
              {
                id: LH.storage.uid('price'),
                productName: productName,
                spec: '',
                price: price,
                currency: selectedCurrency,
                customCurrencyLabel: selectedCurrency === 'OTHER' ? otherLabel : undefined,
                customExchangeRatePerSgd: selectedCurrency === 'OTHER' ? modalRate : undefined,
                quantity: quantity,
                unit: selectedUnit,
                region: resolvedRegion,
                storeName: storeName,
                recordedDate: todayStr,
                createdAt: nowISO,
                updatedAt: nowISO
              }
            ].concat(prev.priceRecords);

        return Object.assign({}, prev, {
          exchangeRateRmPerSgd: nextRates.MYR,
          exchangeRates: nextRates,
          customRegions: nextCustomRegions,
          priceRecords: nextRecords
        });
      });

      closeModal('modal-price');
      showToast(editId ? '比价记录已更新' : '已保存比价记录');
    });

    // ② 先吃清单事件
    $('pantry-mode-priority').addEventListener('click', function () {
      pantryViewMode = 'priority';
      renderPantry();
    });
    $('pantry-mode-all').addEventListener('click', function () {
      pantryViewMode = 'all';
      renderPantry();
    });
    $('btn-open-add-pantry').addEventListener('click', openAddPantryModal);
    $('pantry-search').addEventListener('input', renderPantry);
    $('btn-clear-pantry-search').addEventListener('click', function () {
      $('pantry-search').value = '';
      renderPantry();
      $('pantry-search').focus();
    });

    $('pantry-warn-days-input').addEventListener('change', function () {
      const clamped = LH.logic.clampWarningDays($('pantry-warn-days-input').value);
      $('pantry-warn-days-input').value = String(clamped);
      mutateData(function (prev) {
        return Object.assign({}, prev, { expiryWarningDays: clamped });
      });
    });

    $('btn-add-pantry-loc').addEventListener('click', function () {
      const val = $('pantry-custom-loc').value.trim();
      if (!val) return;
      if (getAllPantryLocations().indexOf(val) === -1) {
        mutateData(function (prev) {
          return Object.assign({}, prev, {
            customPantryLocations: prev.customPantryLocations.concat([val])
          });
        });
      }
      selectedPantryLoc = val;
      $('pantry-custom-loc').value = '';
      renderPantryFormLocChips();
    });

    $('pantry-form').addEventListener('submit', function (e) {
      e.preventDefault();
      const editId = $('pantry-edit-id').value;
      const name = $('pantry-name').value.trim();
      const quantity = $('pantry-qty').value.trim() || '1';
      const unit = ($('pantry-unit').value || '').trim();
      const expiryDate = $('pantry-expiry').value;
      if (!name || !expiryDate) return showToast('请填写食品名称和到期日');

      const nowISO = new Date().toISOString();
      mutateData(function (prev) {
        const nextItems = editId
          ? prev.pantryItems.map(function (i) {
              if (i.id !== editId) return i;
              return Object.assign({}, i, {
                name: name,
                quantity: quantity,
                unit: unit,
                location: selectedPantryLoc,
                expiryDate: expiryDate,
                updatedAt: nowISO
              });
            })
          : [
              {
                id: LH.storage.uid('pantry'),
                name: name,
                quantity: quantity,
                unit: unit,
                location: selectedPantryLoc,
                expiryDate: expiryDate,
                createdAt: nowISO,
                updatedAt: nowISO
              }
            ].concat(prev.pantryItems);
        return Object.assign({}, prev, { pantryItems: nextItems });
      });

      closeModal('modal-pantry');
      showToast(editId ? '食品已更新' : '已加入冰箱清单');
    });

    // ③ 家里物品管理事件
    $('home-search').addEventListener('input', renderHomeStorage);
    $('btn-clear-home-search').addEventListener('click', function () {
      $('home-search').value = '';
      renderHomeStorage();
      $('home-search').focus();
    });
    $('btn-open-add-container').addEventListener('click', openAddContainerModal);

    $('btn-add-container-cat').addEventListener('click', function () {
      const val = $('container-custom-cat').value.trim();
      if (!val) return;
      if (getAllContainerCategories().indexOf(val) === -1) {
        mutateData(function (prev) {
          return Object.assign({}, prev, {
            customContainerCategories: (prev.customContainerCategories || []).concat([val])
          });
        });
      }
      selectedContainerCat = val;
      $('container-custom-cat').value = '';
      renderContainerFormCatChips();
    });

    $('container-form').addEventListener('submit', function (e) {
      e.preventDefault();
      const editId = $('container-edit-id').value;
      const name = $('container-name').value.trim();
      const room = $('container-room').value.trim();
      const batchNames = LH.logic.parseItemBatchInput($('container-items-input').value);
      if (!name) return showToast('请填写箱子或柜子名称');

      const nowISO = new Date().toISOString();
      const newItems = batchNames.map(function (itemName) {
        return { id: LH.storage.uid('hi'), name: itemName };
      });

      mutateData(function (prev) {
        const list = prev.homeContainers || [];
        const nextContainers = editId
          ? list.map(function (c) {
              if (c.id !== editId) return c;
              return Object.assign({}, c, {
                name: name,
                category: selectedContainerCat,
                room: room,
                items: (c.items || []).concat(newItems),
                updatedAt: nowISO
              });
            })
          : [
              {
                id: LH.storage.uid('box'),
                name: name,
                category: selectedContainerCat,
                room: room,
                items: newItems,
                createdAt: nowISO,
                updatedAt: nowISO
              }
            ].concat(list);
        return Object.assign({}, prev, { homeContainers: nextContainers });
      });

      closeModal('modal-container');
      showToast(editId ? '收纳信息已更新' : '已保存收纳位置');
    });

    document.addEventListener('submit', function (e) {
      const form = e.target;
      if (form && form.hasAttribute('data-home-quick-add')) {
        e.preventDefault();
        const containerId = form.getAttribute('data-home-quick-add');
        const input = form.querySelector('input');
        const batchNames = LH.logic.parseItemBatchInput(input ? input.value : '');
        if (!batchNames.length) return showToast('请先输入物品名称');

        const nowISO = new Date().toISOString();
        const added = batchNames.map(function (n) {
          return { id: LH.storage.uid('hi'), name: n };
        });

        mutateData(function (prev) {
          return Object.assign({}, prev, {
            homeContainers: (prev.homeContainers || []).map(function (c) {
              if (c.id !== containerId) return c;
              return Object.assign({}, c, {
                items: (c.items || []).concat(added),
                updatedAt: nowISO
              });
            })
          });
        });

        if (input) input.value = '';
        showToast('已添加 ' + added.length + ' 件物品');
      }
    });

    // ④ 智能开关事件
    $('switch-search').addEventListener('input', renderSwitches);
    $('btn-open-add-switch').addEventListener('click', openAddSwitchModal);
    $('btn-open-tuya-setup').addEventListener('click', openTuyaSetupModal);
    $('btn-switch-go-login').addEventListener('click', function () {
      const m = LH.sync.getMeta();
      $('sync-sb-url').value = m.config.supabaseUrl || '';
      $('sync-sb-key').value = m.config.supabaseAnonKey || '';
      renderSyncStatus(LH.sync.getStatus());
      openModal('modal-sync');
    });
    $('btn-switches-refresh').addEventListener('click', handleRefreshSwitches);
    $('btn-switches-discover').addEventListener('click', handleDiscoverDevices);
    $('switch-dp-code').addEventListener('input', renderSwitchDpChips);

    $('btn-tuya-quick-renew').addEventListener('click', function () {
      const plan = LH.logic.computeTuyaRenewalPlan(new Date());
      applyTuyaTrialExpiry(plan.trialExpiryDate, true);
    });

    $('btn-save-tuya-meta').addEventListener('click', function () {
      const fnName = ($('tuya-fn-name').value || '').trim() || 'tuya-switch';
      const nowISO = new Date().toISOString();
      mutateData(function (prev) {
        return Object.assign({}, prev, {
          tuyaTrialMeta: Object.assign({}, LH.logic.normalizeTuyaTrialMeta(prev.tuyaTrialMeta), {
            edgeFunctionName: fnName,
            updatedAt: nowISO
          })
        });
      });
      showToast('已保存函数名：' + fnName);
    });

    $('btn-tuya-ping').addEventListener('click', handlePingTuya);

    $('btn-tuya-save-expiry').addEventListener('click', function () {
      applyTuyaTrialExpiry($('tuya-trial-expiry').value, false);
    });

    $('btn-tuya-mark-renewed').addEventListener('click', function () {
      const plan = LH.logic.computeTuyaRenewalPlan(new Date());
      applyTuyaTrialExpiry(plan.trialExpiryDate, true);
    });

    $('switch-form').addEventListener('submit', function (e) {
      e.preventDefault();
      const editId = $('switch-edit-id').value;
      const name = $('switch-name').value.trim();
      const room = $('switch-room').value.trim();
      const deviceId = $('switch-device-id').value.trim();
      const dpCode = $('switch-dp-code').value.trim() || 'switch_1';

      if (!name) return showToast('请填写开关名称');
      if (!/^[a-zA-Z0-9_-]{4,64}$/.test(deviceId)) {
        return showToast('Device ID 格式不正确（通常为字母与数字，至少 4 位）');
      }
      if (!/^[a-zA-Z0-9_]{1,40}$/.test(dpCode)) {
        return showToast('DP Code 格式不正确，例如 switch_1 或 switch_led');
      }

      const nowISO = new Date().toISOString();
      mutateData(function (prev) {
        const list = prev.smartSwitches || [];
        const nextList = editId
          ? list.map(function (s) {
              if (s.id !== editId) return s;
              return Object.assign({}, s, {
                name: name,
                room: room,
                deviceId: deviceId,
                dpCode: dpCode,
                updatedAt: nowISO
              });
            })
          : [
              {
                id: LH.storage.uid('sw'),
                name: name,
                room: room,
                deviceId: deviceId,
                dpCode: dpCode,
                lastState: null,
                online: null,
                lastCheckedAt: '',
                createdAt: nowISO,
                updatedAt: nowISO
              }
            ].concat(list);
        return Object.assign({}, prev, { smartSwitches: nextList });
      });

      closeModal('modal-switch');
      showToast(editId ? '开关信息已更新' : '已添加 Wi-Fi 开关');
    });

    // ⑤ 自订提醒与响铃弹窗事件
    $('btn-open-add-reminder').addEventListener('click', openAddReminderModal);

    $('btn-req-web-notif').addEventListener('click', async function () {
      if (typeof Notification === 'undefined') {
        showToast('当前浏览器不支持系统通知，请使用 Google 日历或保持页内响铃');
        return;
      }
      const perm = await Notification.requestPermission();
      renderReminders();
      if (perm !== 'granted') {
        showToast('通知权限未开启（如之前点过拒绝，请点网址栏左侧图标允许通知）');
      } else {
        showToast('通知权限已开启！点「测试响铃与弹窗」试试看');
      }
    });

    $('btn-test-alarm').addEventListener('click', function () {
      unlockAudioContext();
      const testRem = {
        id: 'test-alarm',
        title: '小哞要喝奶（测试响铃）',
        body: '如果你听到提示音、看到这个弹窗并收到通知，就说明一切正常！',
        attachmentUrl: ''
      };
      showSystemNotification(testRem.title, testRem.body, 'test');
      showAlarmPopout(testRem, false, true);
    });

    $('rem-image-file').addEventListener('change', async function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        remImageDataUrl = await LH.storage.compressImageFile(file);
        $('rem-image-preview').src = remImageDataUrl;
        $('rem-image-preview').classList.remove('hidden');
        $('btn-rem-remove-img').classList.remove('hidden');
      } catch (err) {
        showToast('图片处理失败：' + (err.message || err));
      }
      e.target.value = '';
    });

    $('btn-rem-remove-img').addEventListener('click', function () {
      remImageDataUrl = '';
      $('rem-image-preview').classList.add('hidden');
      $('btn-rem-remove-img').classList.add('hidden');
    });

    $('reminder-form').addEventListener('submit', function (e) {
      e.preventDefault();
      unlockAudioContext();
      const editId = $('rem-edit-id').value;
      const title = $('rem-title').value.trim();
      const body = $('rem-body').value.trim();
      const dateStr = $('rem-date').value;
      const timeStr = $('rem-time').value;
      const url = $('rem-url').value.trim();
      if (!title || !dateStr || !timeStr) return showToast('请填写标题、日期和时间');

      const triggerDate = new Date(dateStr + 'T' + timeStr + ':00');
      if (Number.isNaN(triggerDate.getTime())) return showToast('时间格式无效');

      const nowISO = new Date().toISOString();
      const triggerAtISO = triggerDate.toISOString();

      mutateData(function (prev) {
        const nextRems = editId
          ? prev.reminders.map(function (r) {
              if (r.id !== editId) return r;
              return Object.assign({}, r, {
                title: title,
                body: body,
                triggerAtISO: triggerAtISO,
                advanceMinutes: selectedAdvanceMin,
                attachmentImageUri: remImageDataUrl || undefined,
                attachmentUrl: url || undefined,
                completed: false,
                notifiedAdvanceAt: undefined,
                notifiedOnTimeAt: undefined,
                updatedAt: nowISO
              });
            })
          : [
              {
                id: LH.storage.uid('rem'),
                title: title,
                body: body,
                triggerAtISO: triggerAtISO,
                advanceMinutes: selectedAdvanceMin,
                attachmentImageUri: remImageDataUrl || undefined,
                attachmentUrl: url || undefined,
                completed: false,
                createdAt: nowISO,
                updatedAt: nowISO
              }
            ].concat(prev.reminders);
        return Object.assign({}, prev, { reminders: nextRems });
      });

      closeModal('modal-reminder');
      showToast(editId ? '提醒已更新（旧时间不会再响）' : '已设定提醒，到点会响铃并弹窗');
    });

    // ④ 同步与备份事件
    $('sync-status-pill').addEventListener('click', function () {
      const m = LH.sync.getMeta();
      $('sync-sb-url').value = m.config.supabaseUrl || '';
      $('sync-sb-key').value = m.config.supabaseAnonKey || '';
      renderSyncStatus(LH.sync.getStatus());
      openModal('modal-sync');
    });

    $('btn-save-sync-config').addEventListener('click', function () {
      LH.sync.saveConfig({
        supabaseUrl: $('sync-sb-url').value,
        supabaseAnonKey: $('sync-sb-key').value
      });
      showToast('云端配置已保存在本机');
    });

    $('sync-auth-logged-out').addEventListener('submit', async function (e) {
      e.preventDefault();
      LH.sync.saveConfig({
        supabaseUrl: $('sync-sb-url').value,
        supabaseAnonKey: $('sync-sb-key').value
      });
      try {
        await LH.sync.signIn(
          $('sync-email').value,
          $('sync-password').value,
          function () { return appData; },
          function (merged) {
            appData = merged;
            LH.storage.saveData(appData);
            renderAll();
          }
        );
        $('sync-password').value = '';
        showToast('登录并合并同步成功！');
      } catch (err) {
        showToast('登录失败：' + (err.message || err));
      }
    });

    $('btn-sync-now').addEventListener('click', async function () {
      await LH.sync.syncNow(
        function () { return appData; },
        function (merged) {
          appData = merged;
          LH.storage.saveData(appData);
          renderAll();
        }
      );
      showToast('已尝试合并同步');
    });

    $('btn-sync-logout').addEventListener('click', function () {
      LH.sync.signOut();
      showToast('已退出登录（本地数据仍保留）');
    });

    $('btn-export-json').addEventListener('click', function () {
      const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), data: appData }, null, 2)], {
        type: 'application/json;charset=utf-8'
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = '牛牛生活小管家_备份_' + LH.logic.formatLocalDate(new Date()) + '.json';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 100);
      showToast('已导出完整数据备份');
    });

    $('input-import-json').addEventListener('change', function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const parsed = JSON.parse(reader.result);
          const payload = LH.storage.normalizeData(parsed && parsed.data ? parsed.data : parsed);
          mutateData(function () { return payload; });
          showToast('备份已成功恢复！');
        } catch (err) {
          showToast('恢复失败：备份文件格式不正确');
        }
        e.target.value = '';
      };
      reader.readAsText(file);
    });

    // 全局动态事件委托
    document.addEventListener('click', function (e) {
      const btn = e.target.closest('button');
      if (btn) {
        if (btn.id === 'btn-alarm-dismiss') {
          stopAlarmSoundLoop();
          closeModal('modal-alarm-popout');
          return;
        }
        if (btn.id === 'btn-alarm-snooze') {
          stopAlarmSoundLoop();
          closeModal('modal-alarm-popout');
          if (activeAlarmReminderId) {
            const targetId = activeAlarmReminderId;
            const nextIso = new Date(Date.now() + 5 * 60 * 1000).toISOString();
            mutateData(function (prev) {
              return Object.assign({}, prev, {
                reminders: prev.reminders.map(function (r) {
                  if (r.id !== targetId) return r;
                  return Object.assign({}, r, {
                    triggerAtISO: nextIso,
                    notifiedOnTimeAt: undefined,
                    notifiedAdvanceAt: undefined,
                    updatedAt: new Date().toISOString()
                  });
                })
              });
            });
            showToast('已延后 5 分钟再次提醒');
          }
          return;
        }
        if (btn.id === 'btn-alarm-complete') {
          stopAlarmSoundLoop();
          closeModal('modal-alarm-popout');
          if (activeAlarmReminderId) {
            const targetId = activeAlarmReminderId;
            mutateData(function (prev) {
              return Object.assign({}, prev, {
                reminders: prev.reminders.map(function (r) {
                  if (r.id !== targetId) return r;
                  return Object.assign({}, r, { completed: true, updatedAt: new Date().toISOString() });
                })
              });
            });
            showToast('已完成该提醒');
          }
          return;
        }

        if (btn.hasAttribute('data-disp-cur')) {
          const nextDisp = btn.getAttribute('data-disp-cur') === 'MYR' ? 'MYR' : 'SGD';
          mutateData(function (prev) {
            return Object.assign({}, prev, { displayUnitCurrency: nextDisp });
          });
          return;
        }
        if (btn.hasAttribute('data-region-mode')) {
          setPriceModalRegionMode(btn.getAttribute('data-region-mode'));
          return;
        }
        if (btn.hasAttribute('data-currency')) {
          if (regionMode === '新加坡') {
            selectedCurrency = btn.getAttribute('data-currency');
            renderCurrencyControl();
          }
          return;
        }
        if (btn.hasAttribute('data-unit')) {
          selectedUnit = btn.getAttribute('data-unit');
          renderUnitChips();
          return;
        }
        if (btn.hasAttribute('data-pick-custom-region')) {
          $('price-custom-region').value = btn.getAttribute('data-pick-custom-region');
          renderCustomRegionChips();
          return;
        }
        if (btn.hasAttribute('data-quick-product')) {
          openAddPriceModal(btn.getAttribute('data-quick-product'));
          return;
        }
        if (btn.hasAttribute('data-price-edit')) {
          openEditPriceModal(btn.getAttribute('data-price-edit'));
          return;
        }
        if (btn.hasAttribute('data-price-del')) {
          const id = btn.getAttribute('data-price-del');
          const nowISO = new Date().toISOString();
          mutateData(function (prev) {
            const nextDeleted = Object.assign({}, prev.deletedIds);
            nextDeleted[id] = nowISO;
            return Object.assign({}, prev, {
              deletedIds: nextDeleted,
              priceRecords: prev.priceRecords.filter(function (r) { return r.id !== id; })
            });
          });
          showToast('已删除该条比价记录');
          return;
        }
        if (btn.hasAttribute('data-warn-preset')) {
          const d = LH.logic.clampWarningDays(btn.getAttribute('data-warn-preset'));
          mutateData(function (prev) {
            return Object.assign({}, prev, { expiryWarningDays: d });
          });
          return;
        }
        if (btn.hasAttribute('data-pantry-filter')) {
          pantryLocFilter = btn.getAttribute('data-pantry-filter');
          renderPantry();
          return;
        }
        if (btn.hasAttribute('data-pantry-sort')) {
          const sortVal = btn.getAttribute('data-pantry-sort');
          pantrySortBy = (sortVal === 'name' || sortVal === 'location') ? sortVal : 'expiry';
          renderPantry();
          return;
        }
        if (btn.hasAttribute('data-pantry-minus')) {
          const id = btn.getAttribute('data-pantry-minus');
          const item = (appData.pantryItems || []).find(function (i) { return i.id === id; });
          const dec = item && LH.logic.decrementPantryQuantity(item);
          if (!dec) return;
          const nowISO = new Date().toISOString();
          let nextLabel = '';
          mutateData(function (prev) {
            return Object.assign({}, prev, {
              pantryItems: (prev.pantryItems || []).map(function (i) {
                if (i.id !== id) return i;
                const updated = Object.assign({}, i, {
                  quantity: dec.quantity,
                  unit: dec.unit,
                  updatedAt: nowISO
                });
                nextLabel = LH.logic.formatPantryQuantity(updated);
                return updated;
              })
            });
          });
          showToast('数量已减 1，当前剩余：' + nextLabel);
          return;
        }
        if (btn.hasAttribute('data-pantry-form-loc')) {
          selectedPantryLoc = btn.getAttribute('data-pantry-form-loc');
          renderPantryFormLocChips();
          return;
        }
        if (btn.hasAttribute('data-pantry-edit')) {
          openEditPantryModal(btn.getAttribute('data-pantry-edit'));
          return;
        }
        if (btn.hasAttribute('data-pantry-eat') || btn.hasAttribute('data-pantry-discard')) {
          const isEat = btn.hasAttribute('data-pantry-eat');
          const id = btn.getAttribute(isEat ? 'data-pantry-eat' : 'data-pantry-discard');
          const nowISO = new Date().toISOString();
          mutateData(function (prev) {
            const nextDeleted = Object.assign({}, prev.deletedIds);
            nextDeleted[id] = nowISO;
            return Object.assign({}, prev, {
              deletedIds: nextDeleted,
              pantryItems: prev.pantryItems.filter(function (i) { return i.id !== id; })
            });
          });
          showToast(isEat ? '已标记为吃完了 ✅' : '已标记为丢掉了 🗑');
          return;
        }
        if (btn.hasAttribute('data-home-sort')) {
          homeSortBy = btn.getAttribute('data-home-sort') === 'area' ? 'area' : 'name';
          renderHomeStorage();
          return;
        }
        if (btn.hasAttribute('data-home-cat-filter')) {
          homeCatFilter = btn.getAttribute('data-home-cat-filter');
          renderHomeStorage();
          return;
        }
        if (btn.hasAttribute('data-container-form-cat')) {
          selectedContainerCat = btn.getAttribute('data-container-form-cat');
          renderContainerFormCatChips();
          return;
        }
        if (btn.hasAttribute('data-home-edit')) {
          openEditContainerModal(btn.getAttribute('data-home-edit'));
          return;
        }
        if (btn.hasAttribute('data-home-del')) {
          const id = btn.getAttribute('data-home-del');
          const nowISO = new Date().toISOString();
          mutateData(function (prev) {
            const nextDeleted = Object.assign({}, prev.deletedIds);
            nextDeleted[id] = nowISO;
            return Object.assign({}, prev, {
              deletedIds: nextDeleted,
              homeContainers: (prev.homeContainers || []).filter(function (c) { return c.id !== id; })
            });
          });
          showToast('已删除该收纳箱/柜');
          return;
        }
        if (btn.hasAttribute('data-home-item-del')) {
          const parts = btn.getAttribute('data-home-item-del').split('|');
          const containerId = parts[0];
          const itemId = parts[1];
          const nowISO = new Date().toISOString();
          mutateData(function (prev) {
            return Object.assign({}, prev, {
              homeContainers: (prev.homeContainers || []).map(function (c) {
                if (c.id !== containerId) return c;
                return Object.assign({}, c, {
                  items: (c.items || []).filter(function (it) { return it.id !== itemId; }),
                  updatedAt: nowISO
                });
              })
            });
          });
          showToast('已移出该物品');
          return;
        }
        if (btn.hasAttribute('data-switch-dp')) {
          $('switch-dp-code').value = btn.getAttribute('data-switch-dp');
          renderSwitchDpChips();
          return;
        }
        if (btn.hasAttribute('data-switch-room')) {
          switchRoomFilter = btn.getAttribute('data-switch-room');
          renderSwitches();
          return;
        }
        if (btn.hasAttribute('data-switch-toggle')) {
          handleToggleSwitch(btn.getAttribute('data-switch-toggle'));
          return;
        }
        if (btn.hasAttribute('data-switch-edit')) {
          openEditSwitchModal(btn.getAttribute('data-switch-edit'));
          return;
        }
        if (btn.hasAttribute('data-switch-del')) {
          const id = btn.getAttribute('data-switch-del');
          const nowISO = new Date().toISOString();
          mutateData(function (prev) {
            const nextDeleted = Object.assign({}, prev.deletedIds);
            nextDeleted[id] = nowISO;
            return Object.assign({}, prev, {
              deletedIds: nextDeleted,
              smartSwitches: (prev.smartSwitches || []).filter(function (s) { return s.id !== id; })
            });
          });
          showToast('已删除该开关卡片');
          return;
        }
        if (btn.hasAttribute('data-rem-adv')) {
          selectedAdvanceMin = Number(btn.getAttribute('data-rem-adv')) || 0;
          renderAdvanceChips();
          return;
        }
        if (btn.hasAttribute('data-rem-toggle')) {
          e.stopPropagation();
          const id = btn.getAttribute('data-rem-toggle');
          if (activeAlarmReminderId === id) {
            stopAlarmSoundLoop();
            closeModal('modal-alarm-popout');
          }
          const nowISO = new Date().toISOString();
          mutateData(function (prev) {
            return Object.assign({}, prev, {
              reminders: prev.reminders.map(function (r) {
                if (r.id !== id) return r;
                return Object.assign({}, r, {
                  completed: !r.completed,
                  notifiedOnTimeAt: undefined,
                  notifiedAdvanceAt: undefined,
                  updatedAt: nowISO
                });
              })
            });
          });
          return;
        }
        if (btn.hasAttribute('data-rem-edit')) {
          e.stopPropagation();
          openEditReminderModal(btn.getAttribute('data-rem-edit'));
          return;
        }
        if (btn.hasAttribute('data-rem-del')) {
          e.stopPropagation();
          const id = btn.getAttribute('data-rem-del');
          if (activeAlarmReminderId === id) {
            stopAlarmSoundLoop();
            closeModal('modal-alarm-popout');
          }
          const nowISO = new Date().toISOString();
          mutateData(function (prev) {
            const nextDeleted = Object.assign({}, prev.deletedIds);
            nextDeleted[id] = nowISO;
            return Object.assign({}, prev, {
              deletedIds: nextDeleted,
              reminders: prev.reminders.filter(function (r) { return r.id !== id; })
            });
          });
          closeModal('modal-reminder-detail');
          showToast('已删除提醒');
          return;
        }
      }

      const card = e.target.closest('[data-rem-open]');
      if (card) {
        openReminderDetail(card.getAttribute('data-rem-open'));
      }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    const splash = $('splash-screen');
    if (splash) {
      setTimeout(function () {
        splash.classList.add('fade-out');
        setTimeout(function () {
          splash.classList.add('hidden');
        }, 360);
      }, 3300);
    }

    appData = LH.storage.loadData();
    bindEvents();
    renderAll();

    LH.sync.onStatusChange(renderSyncStatus);
    LH.sync.init(
      function () { return appData; },
      function (merged) {
        appData = merged;
        LH.storage.saveData(appData);
        renderAll();
      }
    );

    // 注册离线 Service Worker，并监听点击通知跳回对应提醒详情
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
      navigator.serviceWorker.register('./sw.js').then(function (reg) {
        swRegistration = reg;
      }).catch(function () {});

      navigator.serviceWorker.addEventListener('message', function (event) {
        if (event.data && event.data.type === 'OPEN_REMINDER' && event.data.reminderId) {
          switchTab('reminders');
          openReminderDetail(event.data.reminderId);
        }
      });
    }

    // 检查是否通过点击通知启动带 ?openReminder=
    const params = new URLSearchParams(location.search);
    const openId = params.get('openReminder');
    if (openId) {
      switchTab('reminders');
      openReminderDetail(openId);
    }

    // 每秒检测一次到点提醒 + 切回前台立刻检测
    checkDueReminders();
    setInterval(checkDueReminders, 1000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        checkDueReminders();
      }
    });
  });
})(window);
