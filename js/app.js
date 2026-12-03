(function (global) {
  'use strict';

  const LH = (global.LH = global.LH || {});

  const TAB_TITLES = {
    compare: '购物比价',
    pantry: '冰箱零食先吃清单',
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

  // 购物比价状态
  let regionMode = '马来西亚';
  let selectedCurrency = 'RM';
  let selectedUnit = 'g';

  // 先吃清单状态
  let pantryViewMode = 'priority';
  let pantryLocFilter = '全部';
  let selectedPantryLoc = '冷藏';

  // 自订提醒状态
  let selectedAdvanceMin = 0;
  let remImageDataUrl = '';
  let toastTimer = null;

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
    ['compare', 'pantry', 'reminders'].forEach(function (t) {
      $('tab-' + t).classList.toggle('hidden', t !== tab);
    });
    document.querySelectorAll('.nav-tab').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tab);
    });
  }

  /* ==================== ① 购物比价渲染与表单 ==================== */
  function setPriceModalRegionMode(mode) {
    regionMode = mode;
    document.querySelectorAll('[data-region-mode]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-region-mode') === mode);
    });
    $('custom-region-wrap').classList.toggle('hidden', mode !== '其他');

    if (mode === '新加坡') setPriceModalCurrency('SGD');
    else if (mode === '马来西亚') setPriceModalCurrency('RM');
    else setPriceModalCurrency('OTHER');
  }

  function setPriceModalCurrency(cur) {
    selectedCurrency = cur;
    document.querySelectorAll('[data-currency]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-currency') === cur);
    });
    const showOther = regionMode === '其他' || cur === 'OTHER';
    $('other-rate-box').classList.toggle('hidden', !showOther);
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
    $('other-rate-input').value = '';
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

    if (rec.region === '新加坡' || rec.region === '马来西亚') {
      setPriceModalRegionMode(rec.region);
      $('price-custom-region').value = '';
    } else {
      setPriceModalRegionMode('其他');
      $('price-custom-region').value = rec.region || '';
    }
    setPriceModalCurrency(rec.currency || 'RM');
    $('other-rate-input').value = rec.customExchangeRatePerSgd ? String(rec.customExchangeRatePerSgd) : '';
    $('other-currency-label').value =
      rec.customCurrencyLabel && rec.customCurrencyLabel !== 'Other' ? rec.customCurrencyLabel : '';
    renderUnitChips();
    renderCustomRegionChips();
    openModal('modal-price');
  }

  function renderCompare() {
    const rmInput = $('rm-rate-input');
    if (document.activeElement !== rmInput) {
      rmInput.value = String(appData.exchangeRateRmPerSgd || 3.3);
    }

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
    let groups = LH.logic.buildProductComparisons(appData.priceRecords, appData.exchangeRateRmPerSgd);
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
          '<div class="empty-sub">点击右上角「＋ 记一笔」，记录不同地区或超市的价格，自动换算 SGD 单价找出最便宜的一家。</div>' +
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
                '<div class="unit-group-title">按 ' + esc(ug.unitBaseLabel) + ' 比较（SGD）</div>' +
                ug.records.map(function (rec) {
                  let origStr = '';
                  if (rec.currency === 'SGD') {
                    origStr = '原价 SGD ' + Number(rec.price).toFixed(2);
                  } else if (rec.currency === 'OTHER') {
                    origStr =
                      '原价 ' + esc(rec.customCurrencyLabel || 'Other') + ' ' + Number(rec.price).toFixed(2) +
                      '（1 SGD = ' + esc(rec.customExchangeRatePerSgd || '-') + '，约 SGD ' + rec.priceInSgd.toFixed(2) + '）';
                  } else {
                    origStr = '原价 RM ' + Number(rec.price).toFixed(2) + '（约 SGD ' + rec.priceInSgd.toFixed(2) + '）';
                  }
                  return (
                    '<div class="price-row' + (rec.isCheapest ? ' cheapest' : '') + '">' +
                      '<div style="min-width:0;flex:1;">' +
                        '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                          (rec.isCheapest ? '<span class="badge badge-cheapest">最便宜</span>' : '') +
                          '<strong>' + esc(rec.locationDisplay) + '</strong>' +
                        '</div>' +
                        '<div style="font-size:12px;color:var(--text-secondary);margin-top:4px;">' +
                          origStr + ' · ' + esc(rec.quantity) + esc(rec.unit) +
                        '</div>' +
                        '<div style="font-size:11px;color:var(--text-muted);margin-top:2px;">记录日期：' + esc(rec.recordedDate) + '</div>' +
                      '</div>' +
                      '<div class="price-col">' +
                        '<div>' +
                          '<div class="unit-price">SGD ' + rec.unitPriceSgd.toFixed(2) + '</div>' +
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

  /* ==================== ② 冰箱零食先吃清单渲染与表单 ==================== */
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
    $('pantry-qty').value = item.quantity;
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

    return (
      '<div class="card pantry-card' + cls + '">' +
        '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">' +
          '<div>' +
            '<strong style="font-size:15.5px;">' + esc(item.name) + '</strong>' +
            '<div style="font-size:12.5px;color:var(--text-secondary);margin-top:3px;">位置：' + esc(item.location) + ' · 数量：' + esc(item.quantity) + ' · 到期：' + esc(item.expiryDate) + '</div>' +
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
    const warnDays = appData.expiryWarningDays || 3;
    const res = LH.logic.evaluatePantryItems(appData.pantryItems, warnDays);

    $('pantry-mode-priority').textContent = '先吃首页 (' + (res.expired.length + res.expiringSoon.length) + ')';
    $('pantry-mode-all').textContent = '完整库存 (' + res.allSorted.length + ')';
    $('pantry-mode-priority').classList.toggle('active', pantryViewMode === 'priority');
    $('pantry-mode-all').classList.toggle('active', pantryViewMode === 'all');

    const filterBox = $('pantry-location-filters');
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

    const listEl = $('pantry-list');
    if (pantryViewMode === 'priority') {
      if (!res.expired.length && !res.expiringSoon.length) {
        listEl.innerHTML =
          '<div class="empty-box">' +
            '<div class="empty-title">太棒了！目前没有过期或 ' + warnDays + ' 天内到期的食品</div>' +
            '<div class="empty-sub">首页只显示已过期和快到期食品。想查看全部库存可切换上方「完整库存」。</div>' +
          '</div>';
        return;
      }
      let html = '';
      if (res.expired.length) {
        html += '<div class="section-label" style="color:var(--danger);">🚨 已过期（' + res.expired.length + ' 项 · 请尽快处理）</div>';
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

  /* ==================== ③ 自订提醒渲染与日历闹钟 ==================== */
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
    const d = new Date(Date.now() + 30 * 60 * 1000);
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

  function downloadReminderIcs(id) {
    const rem = appData.reminders.find(function (r) { return r.id === id; });
    if (!rem) return;
    const ics = LH.logic.buildReminderIcs(rem);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = (rem.title || 'reminder').replace(/[\\/:*?"<>|]/g, '_') + '.ics';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
    showToast('已生成日历提醒 (.ics)，打开即可导入手机日历锁屏响铃！');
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
      '<div class="row-2">' +
        '<button type="button" class="btn btn-primary btn-sm" data-rem-ics="' + esc(rem.id) + '">📅 加入手机日历</button>' +
        '<a class="btn btn-outline btn-sm" href="' + esc(gCalUrl) + '" target="_blank" rel="noopener">🗓 Google 日历</a>' +
      '</div>' +
      '<div class="row-2">' +
        '<button type="button" class="btn btn-outline btn-sm" data-rem-edit="' + esc(rem.id) + '">✏ 修改时间/内容</button>' +
        '<button type="button" class="btn btn-danger btn-sm" data-rem-del="' + esc(rem.id) + '">删除提醒</button>' +
      '</div>';
    openModal('modal-reminder-detail');
  }

  function renderReminders() {
    const notifBtn = $('btn-req-web-notif');
    if (typeof Notification !== 'undefined') {
      if (Notification.permission === 'granted') {
        notifBtn.classList.add('hidden');
      } else {
        notifBtn.classList.remove('hidden');
        notifBtn.textContent = Notification.permission === 'denied' ? '通知权限被拒' : '开启网页通知';
      }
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
          '<div class="empty-sub">例如：「周六 10:00：记得带宝宝的备用衣服」。支持附截图或链接，一键加入手机自带日历锁屏准时响。</div>' +
        '</div>';
      return;
    }

    listEl.innerHTML = sorted.map(function (rem) {
      const hasAttach = [rem.attachmentImageUri ? '截图' : '', rem.attachmentUrl ? '链接' : ''].filter(Boolean).join(' + ');
      return (
        '<div class="card reminder-card' + (rem.completed ? ' completed' : '') + '" data-rem-open="' + esc(rem.id) + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
            '<strong class="rem-title" style="font-size:15.5px;">' + esc(rem.title) + '</strong>' +
            '<span class="badge ' + (rem.completed ? 'badge-fresh' : 'badge-soon') + '">' + (rem.completed ? '已完成' : '待提醒') + '</span>' +
          '</div>' +
          (rem.body ? '<div style="font-size:13px;color:var(--text-secondary);">' + esc(rem.body) + '</div>' : '') +
          '<div style="font-size:12.5px;font-weight:700;color:var(--primary);">🕒 ' + esc(formatDisplayDateTime(rem.triggerAtISO)) +
            (rem.advanceMinutes > 0 ? ' · 提前' + rem.advanceMinutes + '分' : '') +
          '</div>' +
          (hasAttach ? '<div style="font-size:12px;color:var(--text-muted);">📎 已附带：' + esc(hasAttach) + '</div>' : '') +
          '<div class="rem-actions">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-rem-ics="' + esc(rem.id) + '">📅 加手机日历</button>' +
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
  }

  function renderAll() {
    renderCompare();
    renderPantry();
    renderReminders();
  }

  /* ==================== 事件绑定 ==================== */
  function bindEvents() {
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
        if (e.target === bg) bg.classList.remove('open');
      });
    });

    // ① 购物比价事件
    $('rm-rate-input').addEventListener('input', function () {
      const val = Number($('rm-rate-input').value);
      if (Number.isFinite(val) && val > 0) {
        mutateData(function (prev) {
          return Object.assign({}, prev, { exchangeRateRmPerSgd: val });
        });
      }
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
      const otherRate = Number($('other-rate-input').value);
      const otherLabel = $('other-currency-label').value.trim() || 'Other';

      if (!productName) return showToast('请填写商品名');
      if (regionMode === '其他' && !resolvedRegion) return showToast('请填写其他地点名称');
      if (!Number.isFinite(price) || price <= 0) return showToast('请输入大于 0 的价格');
      if (selectedCurrency === 'OTHER' && (!Number.isFinite(otherRate) || otherRate <= 0)) {
        return showToast('请输入大于 0 的 SGD : Other 汇率');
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

        const nextRecords = editId
          ? prev.priceRecords.map(function (r) {
              if (r.id !== editId) return r;
              return Object.assign({}, r, {
                productName: productName,
                spec: '',
                price: price,
                currency: selectedCurrency,
                customCurrencyLabel: selectedCurrency === 'OTHER' ? otherLabel : undefined,
                customExchangeRatePerSgd: selectedCurrency === 'OTHER' ? otherRate : undefined,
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
                customExchangeRatePerSgd: selectedCurrency === 'OTHER' ? otherRate : undefined,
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

    // ③ 自订提醒事件
    $('btn-open-add-reminder').addEventListener('click', openAddReminderModal);

    $('btn-req-web-notif').addEventListener('click', async function () {
      if (typeof Notification === 'undefined') {
        showToast('当前浏览器不支持网页通知，请使用「加入手机日历」');
        return;
      }
      const perm = await Notification.requestPermission();
      renderReminders();
      if (perm !== 'granted') {
        showToast('未开启网页通知权限，未设定网页提醒');
      } else {
        showToast('已开启网页通知（建议同时加入手机日历确保锁屏准时响）');
      }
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
      showToast(editId ? '提醒已更新' : '提醒已保存，可点「加手机日历」设锁屏闹钟');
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

    $('btn-sync-login').addEventListener('click', async function () {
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
        if (btn.hasAttribute('data-region-mode')) {
          setPriceModalRegionMode(btn.getAttribute('data-region-mode'));
          return;
        }
        if (btn.hasAttribute('data-currency')) {
          setPriceModalCurrency(btn.getAttribute('data-currency'));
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
        if (btn.hasAttribute('data-pantry-filter')) {
          pantryLocFilter = btn.getAttribute('data-pantry-filter');
          renderPantry();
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
        if (btn.hasAttribute('data-rem-adv')) {
          selectedAdvanceMin = Number(btn.getAttribute('data-rem-adv')) || 0;
          renderAdvanceChips();
          return;
        }
        if (btn.hasAttribute('data-rem-ics')) {
          e.stopPropagation();
          downloadReminderIcs(btn.getAttribute('data-rem-ics'));
          return;
        }
        if (btn.hasAttribute('data-rem-toggle')) {
          e.stopPropagation();
          const id = btn.getAttribute('data-rem-toggle');
          const nowISO = new Date().toISOString();
          mutateData(function (prev) {
            return Object.assign({}, prev, {
              reminders: prev.reminders.map(function (r) {
                if (r.id !== id) return r;
                return Object.assign({}, r, { completed: !r.completed, updatedAt: nowISO });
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

    // 注册离线 Service Worker（http/https 下生效，file:// 下跳过）
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }
  });
})(window);
