(() => {
  const root = document.getElementById('ic168-editor-root');
  if (!root) return;
  const data = JSON.parse(document.getElementById('ic168-initial').textContent);
  const uid = () => 'id_' + crypto.randomUUID().replaceAll('-', '');
  const text = () => ({ th: '', en: '' });
  function element(tag, parent, label) {
    const node = document.createElement(tag);
    if (label !== undefined) node.textContent = label;
    parent.append(node); return node;
  }
  function button(parent, label, action) {
    const node = element('button', parent, label); node.type = 'button'; node.className = 'button'; node.onclick = action; return node;
  }
  function input(parent, label, object, key, multiline = false) {
    const wrap = element('label', parent, label);
    const field = element(multiline ? 'textarea' : 'input', wrap);
    field.value = object[key] || ''; if (!multiline) field.type = 'text';
    field.oninput = () => { object[key] = field.value; }; return field;
  }
  function bilingual(parent, label, value, multiline = false) {
    const row = element('div', parent); row.className = 'ic168-row';
    input(row, label + ' TH', value, 'th', multiline); input(row, label + ' EN', value, 'en', multiline);
  }
  function checkbox(parent, label, object, key) {
    const wrap = element('label', parent); const field = element('input', wrap); field.type = 'checkbox'; field.checked = !!object[key];
    field.onchange = () => { object[key] = field.checked; }; wrap.append(document.createTextNode(' ' + label));
  }
  // One photo per colour, shared by every format (ประกอบฝา / เฉพาะตัว / เฉพาะฝา).
  const isColour = a => a.id === 'color' || (a.label && a.label.th === 'สี');
  function colourImage(parent, value) {
    const wrap = element('div', parent); wrap.className = 'ic168-colour-image';
    if (value.image) { const img = element('img', wrap); img.src = value.image; img.alt = value.label.th || value.label.en; img.width = 64; img.height = 64; }
    else element('small', wrap, 'ยังไม่มีรูป');
    button(wrap, value.image ? 'เปลี่ยนรูป' : 'เลือกรูปสีนี้', () => {
      const frame = wp.media({ title: 'รูปของสี ' + (value.label.th || value.label.en), multiple: false, library: { type: 'image' } });
      frame.on('select', () => { const image = frame.state().get('selection').first().toJSON(); value.image_id = image.id; value.image = image.url; render(); });
      frame.open();
    });
    if (value.image) button(wrap, 'เอารูปออก', () => { value.image_id = 0; value.image = ''; render(); });
  }
  // Older saves kept photos on single variants; lift the first one per colour up to the colour.
  data.attributes.filter(isColour).forEach(a => a.values.forEach(value => {
    if (value.image) return;
    const from = data.variants.find(v => v.options[a.id] === value.id && v.image_id && v.image);
    if (from) { value.image_id = from.image_id; value.image = from.image; }
  }));
  function section(label, open = true) { const node = element('details', root); node.open = open; element('summary', node, label); return node; }
  function specs(parent, array) {
    array.forEach((spec, i) => {
      const row = element('div', parent); row.className = 'ic168-row';
      bilingual(row, 'ชื่อสเปก', spec.label); input(row, 'ค่า / Value', spec, 'value');
      button(row, 'ลบสเปก', () => { array.splice(i, 1); render(); });
    });
    button(parent, 'เพิ่ม Specification', () => { array.push({ label: text(), value: '' }); render(); });
  }
  function render() {
    root.replaceChildren();
    setTimeout(() => document.getElementById('ic168-payload').value = JSON.stringify(data));
    const info = section('ข้อมูลสินค้า');
    input(info, 'รหัสรุ่นเต็ม / Model code', data, 'model');
    bilingual(info, 'ประเภทสินค้า', data.product_type);
    bilingual(info, 'ชื่อสินค้า', data.name);
    bilingual(info, 'รายละเอียด', data.description, true);
    input(info, 'SKU (ถ้ามี)', data, 'sku');
    checkbox(info, 'เปิดแสดงผล (ต้อง Publish และตรวจข้อมูลก่อน)', data, 'visible');
    const label = element('label', info, 'ชนิดสินค้า'); const select = element('select', label);
    [['simple', 'Simple — ไม่มีตัวเลือก'], ['variable', 'Variable — มีตัวเลือก']].forEach(([value, name]) => { const option = element('option', select, name); option.value = value; });
    select.value = data.kind;
    select.onchange = () => {
      if (select.value === 'simple' && (data.attributes.length || data.variants.length)) { alert('ลบตัวเลือกและ Variant ออกจากฟอร์มก่อนเปลี่ยนเป็น Simple ข้อมูล Variant เดิมจะถูกพักเป็น Draft'); select.value = data.kind; return; }
      data.kind = select.value; render();
    };
    specs(section('Specifications — ข้อมูลบรรยาย'), data.specs);
    if (data.kind === 'variable') {
      const attrs = section('ตัวเลือกสินค้า / Attributes');
      data.attributes.forEach((a, i) => {
        const box = element('div', attrs); box.className = 'ic168-item';
        bilingual(box, 'ชื่อตัวเลือก เช่น สี / ฝา', a.label);
        a.values.forEach((v, j) => {
          const row = element('div', box); row.className = 'ic168-row';
          bilingual(row, 'ค่า', v.label); input(row, 'Pantone (ตามต้นฉบับ)', v, 'pantone');
          if (isColour(a)) colourImage(row, v);
          button(row, 'ลบค่า', () => {
            if (data.variants.some(variant => variant.options[a.id] === v.id)) return alert('มี Variant ใช้ค่านี้อยู่ กรุณาแก้ Variant ก่อน');
            a.values.splice(j, 1); render();
          });
        });
        button(box, 'เพิ่มค่า', () => { a.values.push({ id: uid(), label: text() }); render(); });
        button(box, 'ลบตัวเลือกนี้', () => {
          if (data.variants.length) return alert('กรุณานำ Variant ออกจากฟอร์มหรือเปลี่ยนตัวเลือกก่อน เพื่อไม่ให้ข้อมูลอ้างอิงหาย');
          data.attributes.splice(i, 1); render();
        });
      });
      if (data.attributes.some(isColour)) button(attrs, 'จับรูปตามสีจากคลังสื่อ', async (event) => {
        // One request: media whose title/filename is "<MODEL>-<สี>", e.g. HL050D-ขาว.webp
        const colour = data.attributes.find(isColour);
        if (!colour || !data.model) return alert('รุ่นนี้ไม่มีตัวเลือกสี');
        event.target.disabled = true;
        try {
          const res = await fetch(`${ic168Rest.root}wp/v2/media?search=${encodeURIComponent(data.model)}&per_page=100&media_type=image&_fields=id,source_url,title`,
            { headers: { 'X-WP-Nonce': ic168Rest.nonce } });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const media = await res.json();
          const name = m => [m.title?.rendered || '', decodeURIComponent(m.source_url.split('/').pop().replace(/\.[a-z0-9]+$/i, ''))];
          // "HL050D-ขาว", "HL050D (ขาว)" and "HL050D-ขาว-scaled" all match.
          const norm = s => s.normalize('NFC').toLowerCase().replace(/\s*\(\s*/g, '-').replace(/[)\s]/g, '').replace(/-(scaled|\d+x\d+)$/, '');
          let matched = 0; const missing = [];
          colour.values.forEach(value => {
            const want = norm(data.model + '-' + value.label.th);
            const hit = media.find(m => name(m).some(n => norm(n) === want));
            if (hit) { value.image_id = hit.id; value.image = hit.source_url; matched++; } else if (!value.image) missing.push(value.label.th);
          });
          render();
          alert(`ใส่รูปให้ ${matched} จาก ${colour.values.length} สี` + (missing.length ? `\nยังไม่มีรูปของสี: ${missing.join(', ')}\n(ตั้งชื่อไฟล์เป็น ${data.model}-ชื่อสี เช่น ${data.model}-ขาว.webp)` : '') + '\nกดอัปเดตเพื่อบันทึก');
        } catch (error) { alert('ค้นคลังสื่อไม่สำเร็จ: ' + error.message); event.target.disabled = false; }
      });
      button(attrs, 'เพิ่ม Attribute', () => { data.attributes.push({ id: uid(), label: text(), values: [] }); render(); });
      const variants = section('Variants — เพิ่มเฉพาะชุดที่มีสินค้าจริง');
      if (data.variants.length) button(variants, 'เปิดและเผยแพร่ทุกตัวเลือก', () => {
        if (confirm('เปิดแสดงและเผยแพร่ทั้ง ' + data.variants.length + ' ตัวเลือก? (ยังต้องกดอัปเดตเพื่อบันทึก)')) {
          data.variants.forEach(v => { v.visible = true; v.published = true; }); render();
        }
      });
      data.variants.forEach((v, i) => {
        const box = element('details', variants); element('summary', box, v.sku || v.id);
        input(box, 'รหัสตัวเลือก / Variant ID', v, 'id').readOnly = !!v.post_id;
        input(box, 'SKU (ถ้ามี)', v, 'sku');
        data.attributes.forEach(a => {
          const wrap = element('label', box, a.label.th || a.label.en || a.id); const picker = element('select', wrap);
          const empty = element('option', picker, '— เลือกค่า —'); empty.value = '';
          a.values.forEach(value => { const option = element('option', picker, value.label.th || value.label.en); option.value = value.id; });
          picker.value = v.options[a.id] || ''; picker.onchange = () => { v.options[a.id] = picker.value; };
        });
        checkbox(box, 'เปิดตัวเลือกนี้', v, 'visible');
        checkbox(box, 'เผยแพร่ Variant นี้ (ติ๊กเมื่อยืนยันแล้ว)', v, 'published');
        specs(box, v.specs);
        button(box, 'นำ Variant ออกจากรายการ', () => { if (confirm('พัก Variant นี้เป็น Draft และซ่อนเมื่อบันทึก?')) { data.variants.splice(i, 1); render(); } });
      });
      button(variants, 'เพิ่ม Variant', () => { data.variants.push({ id: uid(), sku: '', options: {}, visible: false, published: false, image: '', specs: [] }); render(); });
    }
    const seo = section('SEO Metadata', false);
    bilingual(seo, 'SEO title', data.seo.title); bilingual(seo, 'SEO description', data.seo.description, true);
    checkbox(seo, 'อนุญาตให้ Search Engine จัดทำดัชนี', data.seo, 'index');
  }
  // The block editor saves meta boxes via AJAX without a form submit, so keep the hidden
  // payload in sync on every edit instead of only on submit.
  const payload = document.getElementById('ic168-payload');
  const sync = () => { payload.value = JSON.stringify(data); };
  root.addEventListener('input', sync);
  root.addEventListener('change', sync);
  root.addEventListener('click', () => setTimeout(sync));
  render();
  document.getElementById('post').addEventListener('submit', sync);
})();
