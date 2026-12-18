// ==UserScript==
// @name         SAPO EXTENSION
// @namespace    sapo-extension
// @version      1.2.0
// @description  Bộ công cụ tiện ích cho Sapo POS – tự động hóa thao tác bán hàng
// @match        https://*.mysapo.net/admin/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_setClipboard
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/chinhcc7/sapo-extension/main/sapo-extension.user.js
// @downloadURL  https://raw.githubusercontent.com/chinhcc7/sapo-extension/main/sapo-extension.user.js
// ==/UserScript==

/*
 * MỖI LẦN SỬA CODE: tăng @version ở trên (vd 1.0.0 -> 1.0.1) rồi đẩy lên GitHub.
 * Tampermonkey chỉ cập nhật khi thấy số version mới lớn hơn.
 *
 * THÊM TÍNH NĂNG MỚI: thêm 1 khối SapoExt.register({...}) trong phần "CÁC TÍNH NĂNG" bên dưới.
 */

(function () {
  'use strict';

  // ============================================================
  //  LÕI (không cần sửa khi thêm tính năng)
  // ============================================================
  const SapoExt = (() => {
    const features = [];
    const diag = {};   // mỗi tính năng có thể thêm hàm trả về thông tin chẩn đoán
    const STORE_KEY = 'sapoSettings';
    let settings = GM_getValue(STORE_KEY, null) || { global: { debug: true }, features: {} };

    const save = () => GM_setValue(STORE_KEY, settings);

    function featureCfg(f) {
      if (!settings.features[f.id]) settings.features[f.id] = {};
      const c = settings.features[f.id];
      if (c.enabled === undefined) c.enabled = f.defaultEnabled;
      c.options = c.options || {};
      for (const o of f.options || []) if (c.options[o.id] === undefined) c.options[o.id] = o.default;
      return c;
    }

    const log = (id, ...a) => settings.global.debug && console.log(`[SAPO EXT][${id}]`, ...a);

    // ---- Tiện ích DOM ----
    const dom = {
      findByText(text, root = document.body) {
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = w.nextNode())) if (n.nodeValue && n.nodeValue.trim() === text) return n.parentElement;
        return null;
      },
      findNear(el, selector, levels = 5) {
        for (let i = 0; i < levels && el; i++) {
          const f = el.querySelector(selector);
          if (f) return f;
          el = el.parentElement;
        }
        return null;
      },
      findButton(text, fromEl = document.body, excludeText) {
        let el = fromEl;
        while (el) {
          const b = [...el.querySelectorAll('button')].find(b => {
            const t = b.textContent.trim();
            return t.startsWith(text) && (!excludeText || !t.includes(excludeText));
          });
          if (b) return b;
          if (el === document.body) break;
          el = el.parentElement;
        }
        return null;
      },
      isChecked(sw) {
        const i = sw.matches('input') ? sw : sw.querySelector('input[type="checkbox"]');
        if (i) return i.checked;
        const a = sw.getAttribute('aria-checked');
        if (a != null) return a === 'true';
        return /checked|active|\bon\b/i.test(sw.className);
      },
      isDisabled(el) {
        const i = el.matches('input,button') ? el : el.querySelector('input');
        return (i && i.disabled) || el.getAttribute('aria-disabled') === 'true' ||
          /disabled/i.test(el.className) || !!el.closest('[class*="disabled" i]');
      }
    };

    // ---- Theo dõi thay đổi trang ----
    const watchers = [];
    function startObserver() {
      new MutationObserver(mut => {
        // bỏ qua thay đổi bên trong bảng cài đặt của chính tiện ích
        if (mut.every(m => m.target.id === 'sapo-ext-root' || m.target.closest?.('#sapo-ext-root'))) return;
        for (const w of watchers) {
          clearTimeout(w.timer);
          w.timer = setTimeout(() => { if (w.cfg.enabled) w.fn(); }, w.delay);
        }
      }).observe(document.body, {
        childList: true, subtree: true, attributes: true,
        attributeFilter: ['class', 'disabled', 'aria-disabled', 'aria-checked']
      });
    }

    function start() {
      for (const f of features) {
        const cfg = featureCfg(f);
        try {
          f.init({
            options: cfg.options,                        // đọc trực tiếp, đổi cài đặt có hiệu lực ngay
            log: (...a) => log(f.id, ...a),
            dom,
            onDomChange: (fn, delay = 150) => watchers.push({ fn, delay, cfg, timer: null }),
            isEnabled: () => cfg.enabled
          });
        } catch (e) { console.error('[SAPO EXT]', f.id, e); }
      }
      save();
      startObserver();
      buildPanel();
      log('core', 'Đã chạy, phiên bản', GM_info?.script?.version);
    }

    // ---- Nút nổi + bảng cài đặt ----
    function buildPanel() {
      const host = document.createElement('div');
      host.id = 'sapo-ext-root';
      document.body.appendChild(host);
      const root = host.attachShadow({ mode: 'open' }); // tách CSS, không ảnh hưởng giao diện Sapo

      root.innerHTML = `
        <style>
          * { box-sizing: border-box; font-family: system-ui, "Segoe UI", sans-serif; }
          .fab { position: fixed; right: 0; top: 45%; z-index: 2147483646; width: 34px; height: 40px;
                 border: 0; border-radius: 10px 0 0 10px; background: #1d4ed8; color: #fff; font-weight: 700;
                 font-size: 13px; cursor: pointer; opacity: .55; transition: .2s; box-shadow: 0 2px 8px #0003; }
          .fab:hover, .fab.open { opacity: 1; width: 40px; }
          .panel { position: fixed; right: 48px; top: 30%; z-index: 2147483647; width: 320px; background: #fff;
                   color: #1f2937; border-radius: 12px; box-shadow: 0 10px 30px #0004; overflow: hidden;
                   font-size: 13px; line-height: 1.4; display: none; }
          .panel.open { display: block; }
          header { display: flex; justify-content: space-between; align-items: center; padding: 12px 14px;
                   background: #0a2b6b; color: #fff; }
          header b { font-size: 15px; } header small { opacity: .7; margin-left: 6px; }
          .x { background: none; border: 0; color: #fff; font-size: 18px; cursor: pointer; }
          .list { padding: 4px 14px; max-height: 60vh; overflow: auto; }
          .feature { padding: 10px 0; border-bottom: 1px solid #e5e7eb; }
          .row { display: flex; justify-content: space-between; gap: 10px; align-items: center; }
          .name { font-weight: 600; } .desc { color: #6b7280; font-size: 12px; margin-top: 2px; }
          .opts { margin-top: 6px; } .opts.off { opacity: .4; pointer-events: none; }
          label.opt { display: flex; gap: 6px; align-items: center; margin-top: 4px; cursor: pointer; }
          .foot { padding: 8px 14px; background: #f9fafb; font-size: 12px; }
          .diag { margin-top: 8px; width: 100%; padding: 7px; border: 1px solid #1d4ed8; border-radius: 8px;
                  background: #eff6ff; color: #1d4ed8; font-size: 12px; font-weight: 600; cursor: pointer; }
          .sw { position: relative; width: 36px; height: 20px; flex-shrink: 0; }
          .sw input { opacity: 0; width: 0; height: 0; }
          .sl { position: absolute; inset: 0; background: #d1d5db; border-radius: 20px; cursor: pointer; transition: .2s; }
          .sl::before { content: ""; position: absolute; width: 16px; height: 16px; left: 2px; top: 2px;
                        background: #fff; border-radius: 50%; transition: .2s; }
          .sw input:checked + .sl { background: #1d4ed8; }
          .sw input:checked + .sl::before { transform: translateX(16px); }
        </style>
        <button class="fab" title="SAPO EXTENSION (Alt+S)">SE</button>
        <div class="panel">
          <header><div><b>SAPO EXTENSION</b><small>v${GM_info?.script?.version || ''}</small></div>
            <button class="x" title="Đóng">×</button></header>
          <div class="list"></div>
          <div class="foot"><label class="opt"><input type="checkbox" class="dbg"> Ghi log ra Console (F12)</label>
            <button class="diag">Copy chẩn đoán (gửi cho người hỗ trợ)</button></div>
        </div>`;

      const fab = root.querySelector('.fab');
      const panel = root.querySelector('.panel');
      const toggle = open => {
        const o = open ?? !panel.classList.contains('open');
        panel.classList.toggle('open', o);
        fab.classList.toggle('open', o);
      };
      fab.onclick = () => toggle();
      root.querySelector('.x').onclick = () => toggle(false);
      document.addEventListener('keydown', e => {
        if (e.altKey && (e.key === 's' || e.key === 'S')) { e.preventDefault(); toggle(); }
        if (e.key === 'Escape' && panel.classList.contains('open')) toggle(false);
      });

      const list = root.querySelector('.list');
      for (const f of features) {
        const cfg = featureCfg(f);
        const el = document.createElement('div');
        el.className = 'feature';
        el.innerHTML = `<div class="row"><div><div class="name"></div><div class="desc"></div></div>
          <label class="sw"><input type="checkbox"><span class="sl"></span></label></div><div class="opts"></div>`;
        el.querySelector('.name').textContent = f.name;
        el.querySelector('.desc').textContent = f.description;
        const main = el.querySelector('.sw input');
        const opts = el.querySelector('.opts');
        main.checked = cfg.enabled;
        opts.classList.toggle('off', !cfg.enabled);
        main.onchange = () => { cfg.enabled = main.checked; opts.classList.toggle('off', !cfg.enabled); save(); };

        for (const o of f.options || []) {
          const lab = document.createElement('label');
          lab.className = 'opt';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = cfg.options[o.id];
          cb.onchange = () => { cfg.options[o.id] = cb.checked; save(); };
          lab.append(cb, document.createTextNode(o.label));
          opts.appendChild(lab);
        }
        list.appendChild(el);
      }

      const dbg = root.querySelector('.dbg');
      dbg.checked = settings.global.debug;
      dbg.onchange = () => { settings.global.debug = dbg.checked; save(); };

      const diagBtn = root.querySelector('.diag');
      diagBtn.onclick = async () => {
        const info = { version: GM_info?.script?.version, url: location.href, time: new Date().toISOString(), settings };
        for (const k in diag) { try { info[k] = diag[k](); } catch (e) { info[k] = 'LOI: ' + e.message; } }
        info.pageText = document.body.innerText.slice(0, 1500);
        const txt = JSON.stringify(info, null, 1);
        try { GM_setClipboard(txt, 'text'); } catch (e) { try { await navigator.clipboard.writeText(txt); } catch (e2) {} }
        diagBtn.textContent = 'Đã copy – dán (Ctrl+V) vào chat';
        setTimeout(() => { diagBtn.textContent = 'Copy chẩn đoán (gửi cho người hỗ trợ)'; }, 4000);
      };
    }

    return { register: f => features.push(f), start, dom, diag };
  })();

  // ============================================================
  //  TIỆN ÍCH RIÊNG CHO POPUP LOYALTY (dùng chung cho các tính năng)
  // ============================================================
  const Loyalty = (() => {
    const dom = SapoExt.dom;
    const LABEL = 'Áp dụng chiết khấu hạng thành viên';
    const SWITCH = 'input[type="checkbox"], [role="switch"], [class*="switch" i], [class*="toggle" i]';

    const findLabel = () => dom.findByText(LABEL);

    // Trả về: 'none' (chưa có popup) | 'on' (đã bật) | 'locked' (Sapo khóa) | 'pending' (vừa bấm, chờ cập nhật) | 'noswitch'
    function enableDiscount({ clickApply = true, log = () => {} } = {}) {
      const label = findLabel();
      if (!label) return 'none';
      const sw = dom.findNear(label, SWITCH);
      if (!sw) return 'noswitch';
      if (dom.isChecked(sw)) return 'on';
      if (sw.dataset.sapoextDone) return 'pending';   // đã bấm rồi, chờ giao diện cập nhật
      if (dom.isDisabled(sw)) return 'locked';

      sw.dataset.sapoextDone = '1';
      sw.click();
      log('Đã bật chiết khấu hạng thành viên');
      if (clickApply) {
        setTimeout(() => {
          const btn = dom.findButton('Áp dụng', label, LABEL);
          if (btn && !btn.disabled) { btn.click(); log('Đã bấm Áp dụng'); }
          else log('Nút Áp dụng chưa bấm được');
        }, 300);
      }
      return 'pending';
    }

    function close() {
      const label = findLabel();
      if (!label) return;
      // chỉ bấm "Hủy" của popup; không tìm nút X chung chung để tránh bấm nhầm nút đóng đơn hàng
      const btn = dom.findButton('Hủy', label);
      if (btn) btn.click();
      else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }

    SapoExt.diag.loyaltyPopup = () => {
      const label = findLabel();
      if (!label) return 'popup Loyalty dang dong';
      const sw = dom.findNear(label, SWITCH);
      let p = label; for (let i = 0; i < 3 && p.parentElement; i++) p = p.parentElement;
      return { switchFound: !!sw, checked: sw && dom.isChecked(sw), disabled: sw && dom.isDisabled(sw),
               html: p.outerHTML.replace(/\s+/g, ' ').slice(0, 2000) };
    };

    return { findLabel, enableDiscount, close };
  })();

  // ============================================================
  //  CÁC TÍNH NĂNG – thêm tính năng mới bằng 1 khối register()
  // ============================================================

  SapoExt.register({
    id: 'autoMemberDiscount',
    name: 'Tự bật chiết khấu hạng thành viên',
    description: 'Khi mở popup Loyalty, tự bật "Áp dụng chiết khấu hạng thành viên".',
    defaultEnabled: true,
    options: [
      { id: 'autoClickApply', label: 'Bật xong tự bấm nút "Áp dụng"', default: true }
    ],
    init({ options, log, onDomChange }) {
      onDomChange(() => {
        const r = Loyalty.enableDiscount({ clickApply: options.autoClickApply, log });
        if (r === 'locked') log('Công tắc đang khóa (đơn chưa đủ điều kiện?) – chờ...');
      });
    }
  });

  SapoExt.register({
    id: 'autoOpenLoyalty',
    name: 'Tự mở Loyalty và áp dụng chiết khấu hạng',
    description: 'Khi đơn có khách có hạng thành viên và có sản phẩm, tự mở Loyalty, bật chiết khấu hạng, bấm Áp dụng rồi đóng lại. Mỗi đơn chỉ chạy 1 lần; chạy lại khi đổi khách/đơn hoặc khi lần trước Sapo khóa.',
    defaultEnabled: true,
    options: [],
    init({ log, dom, onDomChange }) {
      let lastSig = null;
      let busy = false;
      const sleep = ms => new Promise(r => setTimeout(r, ms));

      async function waitFor(fn, timeout = 4000) {
        const t0 = Date.now();
        while (Date.now() - t0 < timeout) {
          const v = fn();
          if (v) return v;
          await sleep(150);
        }
        return null;
      }

      // Dòng hạng thành viên của khách, vd "Hạng Vàng: 5,580 Điểm" (chữ có thể bị tách nhiều thẻ)
      function findTierLink() {
        const RE = /^[^:\n]{1,40}:\s*[\d.,]+\s*Điểm$/i;
        let best = null;
        for (const el of document.body.querySelectorAll('*')) {
          if (el.closest('#sapo-ext-root, [role="dialog"], .modal')) continue;
          const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
          if (t.length > 60 || !RE.test(t)) continue;
          best = el;                                       // phần tử sau = sâu hơn
        }
        return best;
      }
      let lastReason = '';
      const why = r => { if (r !== lastReason) { lastReason = r; log(r); } };
      SapoExt.diag.autoOpen = () => {
        const tier = findTierLink();
        let html = 'KHONG THAY';
        if (tier) {
          let p = tier; for (let i = 0; i < 3 && p.parentElement; i++) p = p.parentElement;
          html = p.outerHTML.replace(/\s+/g, ' ').slice(0, 2500);
        }
        return { lastReason, tab: activeOrderTab(), done: [...doneKeys], lockedSig, sig: orderSignature(), tierText: tier && tier.textContent, tierTag: tier && tier.tagName, tierHTML: html };
      };

      function orderSignature() {
        const text = document.body.innerText;
        const count = (text.match(/Sản phẩm\s*\((\d+)\)/) || [])[1] || '0';
        const subtotal = (text.match(/tiền hàng[\s\S]{0,60}?(\d[\d.,]*)\s*[đ₫]/i) || [])[1] || '';
        const customer = (text.match(/[^\n]{1,60}-\s*0\d{8,10}/) || [])[0] || '';
        return { count: +count, customer, sig: `${customer}|${count}|${subtotal}` };
      }

      // Đơn đang mở, vd "Đơn 8" (để mỗi đơn chỉ áp dụng 1 lần)
      function activeOrderTab() {
        const tabs = [...document.querySelectorAll('body *')].filter(el =>
          el.children.length === 0 && /^Đơn\s*\d+$/.test((el.textContent || '').trim()));
        for (const t of tabs) {
          let p = t;
          for (let i = 0; i < 4 && p; i++, p = p.parentElement) {
            if (/active|selected|current/i.test(p.className || '') || p.getAttribute('aria-selected') === 'true') {
              return t.textContent.trim();
            }
          }
        }
        return tabs.length === 1 ? tabs[0].textContent.trim() : '';
      }

      const doneKeys = new Set();    // khách|đơn đã áp dụng xong
      let lockedSig = null;          // lần trước bị khóa ở trạng thái đơn này

      async function run(tier, sig, key) {
        busy = true;
        try {
          log('Đơn thay đổi → tự mở Loyalty', sig);
          (tier.closest('a, button, [role="button"]') || tier).click();
          const label = await waitFor(() => Loyalty.findLabel());
          if (!label) { log('Không mở được popup Loyalty'); return; }

          // chờ công tắc bật xong (tính năng "Tự bật chiết khấu" làm), hoặc tự làm nếu tính năng đó đang tắt
          await sleep(400);
          let r = await waitFor(() => {
            const s = Loyalty.enableDiscount({ clickApply: true, log });
            return s === 'pending' ? null : s;
          }, 2500);
          log('Kết quả:', r || 'hết thời gian chờ');
          if (r === 'locked') { lockedSig = sig; log('Sapo đang khóa – sẽ thử lại khi đơn thay đổi'); }
          else { doneKeys.add(key); log('Đã áp dụng cho', key, '– thêm hàng sẽ không chạy lại'); }

          // nếu popup vẫn mở (đã bật sẵn, bị khóa...) thì đóng lại
          await sleep(800);
          if (Loyalty.findLabel()) Loyalty.close();
        } finally {
          busy = false;
        }
      }

      onDomChange(() => {
        if (busy || Loyalty.findLabel()) return;          // đang chạy hoặc popup đang mở
        const tier = findTierLink();
        if (!tier) {
          // bỏ khách khỏi đơn → Sapo bỏ luôn chiết khấu, nên cho phép chạy lại khi chọn khách lần sau
          const tab = activeOrderTab();
          for (const k of [...doneKeys]) if (k.endsWith('|' + tab)) doneKeys.delete(k);
          lastSig = null;
          return why('Chưa thấy dòng hạng thành viên (chưa chọn khách có hạng?)');
        }
        const { count, sig, customer } = orderSignature();
        if (count < 1) return why('Đơn chưa có sản phẩm');
        const key = `${customer}|${activeOrderTab()}`;
        if (doneKeys.has(key)) return why('Đã áp dụng cho đơn này rồi – không mở lại');
        if (sig === lockedSig) return why('Lần trước bị khóa, chờ đơn thay đổi');
        if (sig === lastSig) return;
        lastSig = sig;
        run(tier, sig, key);
      }, 1200);
    }
  });

  // --- Mẫu thêm tính năng mới (bỏ dấu // để dùng) ---
  // SapoExt.register({
  //   id: 'tenTinhNang',
  //   name: 'Tên hiển thị',
  //   description: 'Mô tả ngắn',
  //   defaultEnabled: false,
  //   options: [ { id: 'tuyChon1', label: 'Mô tả tùy chọn', default: false } ],
  //   init({ options, log, dom, onDomChange }) {
  //     onDomChange(() => {
  //       const el = dom.findByText('Chữ trên giao diện');
  //       if (!el) return;
  //       log('Tìm thấy', el);
  //     });
  //   }
  // });

  SapoExt.start();
})();
