let canvas, ctx, drawCanvas, drawCtx;
let canvasW = 1280, canvasH = 720;
let elements = [];
let selectedElement = null;
let currentTool = 'select';
let bgType = 'solid';
let gradDir = 'to right';
let bgImage = null;
let customFonts = [];
let showGrid = false;
let zoomLevel = 1;
let history = [];
let historyIndex = -1;
let isDragging = false;
let dragOffsetX = 0, dragOffsetY = 0;
let elementIdCounter = 0;

// Drawing state
let isDrawing = false;
let lastDrawX = 0, lastDrawY = 0;
let drawColor = '#e94560';
let drawSize = 4;
let drawTool = 'brush';
let currentDrawPath = null;
let activeDrawElement = null;

// Crop state
let cropMode = false;
let isCropping = false;
let cropStart = {x:0, y:0};
let cropRect = {x:0, y:0, w:0, h:0};

window.addEventListener('DOMContentLoaded', () => {
  canvas = document.getElementById('mainCanvas');
  ctx = canvas.getContext('2d');
  drawCanvas = document.getElementById('drawCanvas');
  drawCtx = drawCanvas.getContext('2d');
  
  updateBackground();
  render();
  updateOutputSize();
  document.getElementById('exportScale').addEventListener('change', updateOutputSize);
  document.addEventListener('keydown', handleKeyboard);
  
  canvas.addEventListener('mousedown', onMouseDown);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mouseup', onMouseUp);
  canvas.addEventListener('mouseleave', onMouseUp);
  
  drawCanvas.addEventListener('mousedown', onDrawStart);
  drawCanvas.addEventListener('mousemove', onDrawMove);
  drawCanvas.addEventListener('mouseup', onDrawEnd);
  drawCanvas.addEventListener('mouseleave', onDrawEnd);
  
  canvas.addEventListener('touchstart', onTouchStart, {passive: false});
  canvas.addEventListener('touchmove', onTouchMove, {passive: false});
  canvas.addEventListener('touchend', onMouseUp);
  
  drawCanvas.addEventListener('touchstart', onTouchDrawStart, {passive: false});
  drawCanvas.addEventListener('touchmove', onTouchDrawMove, {passive: false});
  drawCanvas.addEventListener('touchend', onDrawEnd);
  
  document.getElementById('canvasArea').addEventListener('mousedown', (e) => {
    if (e.target.id === 'canvasArea' || e.target.id === 'canvasWrapper') deselectAll();
  });
  
  document.getElementById('drawSize').addEventListener('input', function() {
    drawSize = parseInt(this.value);
    document.getElementById('drawSizeVal').textContent = drawSize;
  });
  document.getElementById('drawColor').addEventListener('input', function() {
    drawColor = this.value;
    document.getElementById('drawPanelColor').value = drawColor;
    document.getElementById('drawPanelColorHex').value = drawColor;
  });

  // Crop overlay drag
  const cropRectEl = document.getElementById('cropRect');
  cropRectEl.addEventListener('mousedown', onCropStart);
  cropRectEl.addEventListener('touchstart', onCropTouchStart, {passive: false});
});

function setTool(tool) {
  currentTool = tool;
  document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById('tool-' + tool);
  if (btn) btn.classList.add('active');
  
  const wrapper = document.getElementById('canvasWrapper');
  
  if (tool === 'text') { addTextElement(); setTool('select'); }
  else if (tool === 'image') {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*';
    input.onchange = (e) => loadImageElement(e);
    input.click();
    setTool('select');
  }
  else if (tool === 'draw') {
    wrapper.classList.add('drawing-mode');
    activeDrawElement = addDrawElement();
    showToast('Draw on canvas! Click "✅ Done" when finished.');
  }
  else {
    wrapper.classList.remove('drawing-mode');
    if (currentDrawPath) finishDrawing();
  }
  
  if (tool !== 'select' && cropMode) cancelCrop();
}

function createBaseElement(type) {
  return {
    id: ++elementIdCounter, type: type,
    x: canvasW / 2 - 100, y: canvasH / 2 - 30,
    rotation: 0, opacity: 1, selected: false,
    lockRatio: true, originalAspect: 1,
    visible: true, savedOpacity: 1
  };
}

function addTextElement(text = 'Your Text Here') {
  const el = {
    ...createBaseElement('text'), text,
    fontFamily: 'Inter', fontSize: 48, fontWeight: '700',
    fontStyle: 'normal', textDecoration: 'none', textAlign: 'center',
    color: '#ffffff', bgColor: '#000000', showBg: false,
    shadow: { enabled: false, x: 3, y: 3, blur: 4, color: '#000000' },
    effects: { outline: false, glow: false, neon: false, '3d': false, 'gradient-text': false, stroke: false },
    strokeWidth: 2, strokeColor: '#000000', glowColor: '#e94560',
    glowSize: 10, textGradColor2: '#00d2ff', lineHeight: 1.2,
    maxWidth: 0, uppercase: false, lowercase: false,
    letterSpacing: false, letterSpacingValue: 2, strikethrough: false,
    width: 200, height: 60, zIndex: elements.length
  };
  elements.push(el);
  saveHistory();
  selectElement(el);
  render();
  updateLayersList();
  return el;
}

function loadImageElement(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      let w = img.width, h = img.height;
      const maxW = canvasW * 0.6, maxH = canvasH * 0.6;
      if (w > maxW || h > maxH) {
        const scale = Math.min(maxW / w, maxH / h);
        w *= scale; h *= scale;
      }
      const el = {
        ...createBaseElement('image'), image: img, imageSrc: e.target.result,
        width: w, height: h,
        originalWidth: img.width, originalHeight: img.height,
        originalAspect: img.width / img.height,
        radius: 0, flipH: false, flipV: false,
        borderWidth: 0, borderColor: '#ffffff',
        shadow: false, shadowX: 5, shadowY: 5,
        shadowBlur: 10, shadowColor: '#000000',
        zIndex: elements.length
      };
      el.x = (canvasW - w) / 2;
      el.y = (canvasH - h) / 2;
      elements.push(el);
      saveHistory();
      selectElement(el);
      render();
      updateLayersList();
      showToast('Image added! Drag to move, use handles to resize.');
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
  event.target.value = '';
}

function addDrawElement() {
  const el = {
    ...createBaseElement('draw'),
    path: null,
    drawColor: drawColor,
    drawSize: drawSize,
    tool: drawTool,
    width: canvasW,
    height: canvasH,
    x: 0, y: 0,
    zIndex: elements.length
  };
  elements.push(el);
  selectElement(el);
  render();
  updateLayersList();
  return el;
}

function selectElement(el) {
  deselectAll();
  selectedElement = el;
  el.selected = true;
  updatePropertiesPanel();
  render();
}

function deselectAll() {
  selectedElement = null;
  elements.forEach(e => e.selected = false);
  document.getElementById('textProperties').style.display = 'none';
  document.getElementById('imageProperties').style.display = 'none';
  document.getElementById('drawProperties').style.display = 'none';
  render();
}

function deleteSelected() {
  if (!selectedElement) return;
  elements = elements.filter(e => e.id !== selectedElement.id);
  selectedElement = null;
  saveHistory(); render(); updateLayersList();
  showToast('Element deleted');
}

function duplicateSelected() {
  if (!selectedElement) return;
  const clone = JSON.parse(JSON.stringify(selectedElement));
  clone.id = ++elementIdCounter;
  clone.x += 20; clone.y += 20;
  clone.selected = false;
  clone.zIndex = elements.length;
  if (clone.type === 'image' && selectedElement.image) clone.image = selectedElement.image;
  if (clone.type === 'draw' && selectedElement.pathCanvas) clone.pathCanvas = selectedElement.pathCanvas;
  elements.push(clone);
  saveHistory(); selectElement(clone); render(); updateLayersList();
  showToast('Element duplicated');
}

function bringForward() {
  if (!selectedElement) return;
  const idx = elements.indexOf(selectedElement);
  if (idx < elements.length - 1) {
    [elements[idx], elements[idx + 1]] = [elements[idx + 1], elements[idx]];
    elements.forEach((e, i) => e.zIndex = i);
    saveHistory(); render(); updateLayersList();
  }
}

function sendBackward() {
  if (!selectedElement) return;
  const idx = elements.indexOf(selectedElement);
  if (idx > 0) {
    [elements[idx], elements[idx - 1]] = [elements[idx - 1], elements[idx]];
    elements.forEach((e, i) => e.zIndex = i);
    saveHistory(); render(); updateLayersList();
  }
}

function updatePropertiesPanel() {
  const el = selectedElement;
  if (!el) return;
  if (el.type === 'text') {
    document.getElementById('textProperties').style.display = 'block';
    document.getElementById('imageProperties').style.display = 'none';
    document.getElementById('drawProperties').style.display = 'none';
    document.getElementById('textContent').value = el.text;
    document.getElementById('fontFamily').value = el.fontFamily;
    document.getElementById('fontSize').value = el.fontSize;
    document.getElementById('lineHeight').value = el.lineHeight;
    document.getElementById('textColor').value = el.color;
    document.getElementById('textColorHex').value = el.color;
    document.getElementById('textBgColor').value = el.bgColor;
    document.getElementById('textBgColorHex').value = el.bgColor;
    document.getElementById('textX').value = Math.round(el.x);
    document.getElementById('textY').value = Math.round(el.y);
    document.getElementById('textRotation').value = el.rotation;
    document.getElementById('textRotationVal').value = el.rotation;
    document.getElementById('textOpacity').value = el.opacity;
    document.getElementById('textMaxWidth').value = el.maxWidth || 0;
    document.getElementById('strokeWidth').value = el.strokeWidth;
    document.getElementById('strokeColor').value = el.strokeColor;
    document.getElementById('glowColor').value = el.glowColor;
    document.getElementById('glowSize').value = el.glowSize;
    document.getElementById('textGradColor2').value = el.textGradColor2;
    document.getElementById('shadowX').value = el.shadow.x;
    document.getElementById('shadowY').value = el.shadow.y;
    document.getElementById('shadowBlur').value = el.shadow.blur;
    document.getElementById('shadowColor').value = el.shadow.color;
    document.querySelectorAll('#textProperties .style-btn-bold').forEach(b => b.classList.toggle('active', el.fontWeight === '900' || el.fontWeight === 'bold'));
    document.querySelectorAll('#textProperties .style-btn-italic').forEach(b => b.classList.toggle('active', el.fontStyle === 'italic'));
    document.querySelectorAll('#textProperties .style-btn-underline').forEach(b => b.classList.toggle('active', el.textDecoration === 'underline'));
    document.querySelectorAll('.effect-item').forEach(e => e.classList.toggle('active', el.effects[e.dataset.effect]));
  } else if (el.type === 'image') {
    document.getElementById('textProperties').style.display = 'none';
    document.getElementById('imageProperties').style.display = 'block';
    document.getElementById('drawProperties').style.display = 'none';
    document.getElementById('imgX').value = Math.round(el.x);
    document.getElementById('imgY').value = Math.round(el.y);
    document.getElementById('imgWidth').value = Math.round(el.width);
    document.getElementById('imgHeight').value = Math.round(el.height);
    document.getElementById('imgScale').value = el.originalWidth ? Math.round((el.width / el.originalWidth) * 100) : 100;
    document.getElementById('imgScaleVal').textContent = el.originalWidth ? Math.round((el.width / el.originalWidth) * 100) : 100;
    document.getElementById('imgRotation').value = el.rotation;
    document.getElementById('imgRotationVal').textContent = el.rotation;
    document.getElementById('imgOpacity').value = Math.round(el.opacity * 100);
    document.getElementById('imgOpacityVal').textContent = Math.round(el.opacity * 100);
    document.getElementById('imgRadius').value = el.radius || 0;
    document.getElementById('imgRadiusVal').textContent = el.radius || 0;
    document.getElementById('imgBorderWidth').value = el.borderWidth || 0;
    document.getElementById('imgBorderColor').value = el.borderColor || '#ffffff';
    document.getElementById('imgShadow').checked = el.shadow || false;
    document.getElementById('imgShadowControls').style.display = el.shadow ? 'block' : 'none';
    if (el.shadow) {
      document.getElementById('imgShadowX').value = el.shadowX || 5;
      document.getElementById('imgShadowY').value = el.shadowY || 5;
      document.getElementById('imgShadowBlur').value = el.shadowBlur || 10;
      document.getElementById('imgShadowColor').value = el.shadowColor || '#000000';
    }
    document.getElementById('imgLockRatio').checked = el.lockRatio;
    document.getElementById('cropControls').style.display = 'none';
    document.getElementById('cropToggleBtn').textContent = '🔲 Start Crop';
    if (cropMode) cancelCrop();
  } else if (el.type === 'draw') {
    document.getElementById('textProperties').style.display = 'none';
    document.getElementById('imageProperties').style.display = 'none';
    document.getElementById('drawProperties').style.display = 'block';
    document.getElementById('drawPanelColor').value = el.drawColor;
    document.getElementById('drawPanelColorHex').value = el.drawColor;
    document.getElementById('drawPanelSize').value = el.drawSize;
    document.getElementById('drawPanelSizeVal').textContent = el.drawSize;
    document.getElementById('drawX').value = Math.round(el.x);
    document.getElementById('drawY').value = Math.round(el.y);
    document.getElementById('drawWidth').value = Math.round(el.width);
    document.getElementById('drawHeight').value = Math.round(el.height);
    document.getElementById('drawOpacity').value = el.opacity;
    const scale = Math.round((el.width / canvasW) * 100);
    document.getElementById('drawScale').value = scale;
    document.getElementById('drawScaleVal').textContent = scale;
    document.getElementById('drawToolBrush').classList.toggle('active', el.tool === 'brush');
    document.getElementById('drawToolEraser').classList.toggle('active', el.tool === 'eraser');
  }
  updateLayersList();
}

function updateSelectedText() {
  if (!selectedElement || selectedElement.type !== 'text') return;
  const el = selectedElement;
  el.text = document.getElementById('textContent').value;
  el.fontFamily = document.getElementById('fontFamily').value;
  el.fontSize = parseInt(document.getElementById('fontSize').value);
  el.lineHeight = parseFloat(document.getElementById('lineHeight').value);
  el.color = document.getElementById('textColor').value;
  document.getElementById('textColorHex').value = el.color;
  el.bgColor = document.getElementById('textBgColor').value;
  document.getElementById('textBgColorHex').value = el.bgColor;
  el.x = parseInt(document.getElementById('textX').value) || 0;
  el.y = parseInt(document.getElementById('textY').value) || 0;
  el.rotation = parseInt(document.getElementById('textRotation').value);
  document.getElementById('textRotationVal').value = el.rotation;
  el.opacity = parseFloat(document.getElementById('textOpacity').value);
  el.maxWidth = parseInt(document.getElementById('textMaxWidth').value) || 0;
  el.strokeWidth = parseInt(document.getElementById('strokeWidth').value);
  el.strokeColor = document.getElementById('strokeColor').value;
  el.glowColor = document.getElementById('glowColor').value;
  el.glowSize = parseInt(document.getElementById('glowSize').value);
  el.textGradColor2 = document.getElementById('textGradColor2').value;
  el.shadow.x = parseInt(document.getElementById('shadowX').value);
  el.shadow.y = parseInt(document.getElementById('shadowY').value);
  el.shadow.blur = parseInt(document.getElementById('shadowBlur').value);
  el.shadow.color = document.getElementById('shadowColor').value;
  measureText(el);
  render();
}

function updateSelectedImage() {
  if (!selectedElement || selectedElement.type !== 'image') return;
  const el = selectedElement;
  el.x = parseInt(document.getElementById('imgX').value) || 0;
  el.y = parseInt(document.getElementById('imgY').value) || 0;
  const lockRatio = document.getElementById('imgLockRatio').checked;
  const newW = parseInt(document.getElementById('imgWidth').value);
  const newH = parseInt(document.getElementById('imgHeight').value);
  if (lockRatio && newW) {
    el.width = newW;
    el.height = Math.round(newW / el.originalAspect);
    document.getElementById('imgHeight').value = el.height;
  } else if (lockRatio && newH) {
    el.height = newH;
    el.width = Math.round(newH * el.originalAspect);
    document.getElementById('imgWidth').value = el.width;
  } else {
    el.width = newW; el.height = newH;
  }
  el.rotation = parseInt(document.getElementById('imgRotation').value);
  document.getElementById('imgRotationVal').textContent = el.rotation;
  el.opacity = parseInt(document.getElementById('imgOpacity').value) / 100;
  document.getElementById('imgOpacityVal').textContent = document.getElementById('imgOpacity').value;
  el.radius = parseInt(document.getElementById('imgRadius').value);
  document.getElementById('imgRadiusVal').textContent = el.radius;
  el.borderWidth = parseInt(document.getElementById('imgBorderWidth').value) || 0;
  el.borderColor = document.getElementById('imgBorderColor').value;
  el.shadow = document.getElementById('imgShadow').checked;
  document.getElementById('imgShadowControls').style.display = el.shadow ? 'block' : 'none';
  if (el.shadow) {
    el.shadowX = parseInt(document.getElementById('imgShadowX').value) || 0;
    el.shadowY = parseInt(document.getElementById('imgShadowY').value) || 0;
    el.shadowBlur = parseInt(document.getElementById('imgShadowBlur').value) || 0;
    el.shadowColor = document.getElementById('imgShadowColor').value;
  }
  if (el.originalWidth) {
    const scale = Math.round((el.width / el.originalWidth) * 100);
    document.getElementById('imgScale').value = scale;
    document.getElementById('imgScaleVal').textContent = scale;
  }
  render();
}

function updateSelectedDraw() {
  if (!selectedElement || selectedElement.type !== 'draw') return;
  const el = selectedElement;
  el.x = parseInt(document.getElementById('drawX').value) || 0;
  el.y = parseInt(document.getElementById('drawY').value) || 0;
  el.width = parseInt(document.getElementById('drawWidth').value) || canvasW;
  el.height = parseInt(document.getElementById('drawHeight').value) || canvasH;
  el.opacity = parseFloat(document.getElementById('drawOpacity').value);
  render();
}

function updateDrawColor() {
  if (!selectedElement || selectedElement.type !== 'draw') return;
  selectedElement.drawColor = document.getElementById('drawPanelColor').value;
  document.getElementById('drawPanelColorHex').value = selectedElement.drawColor;
  render();
}

function setDrawColor(color) {
  document.getElementById('drawPanelColor').value = color;
  document.getElementById('drawPanelColorHex').value = color;
  if (selectedElement && selectedElement.type === 'draw') selectedElement.drawColor = color;
  render();
}

function updateDrawSize() {
  const val = parseInt(document.getElementById('drawPanelSize').value);
  document.getElementById('drawPanelSizeVal').textContent = val;
  if (selectedElement && selectedElement.type === 'draw') selectedElement.drawSize = val;
}

function setDrawTool(tool) {
  drawTool = tool;
  document.getElementById('drawToolBrush').classList.toggle('active', tool === 'brush');
  document.getElementById('drawToolEraser').classList.toggle('active', tool === 'eraser');
  if (selectedElement && selectedElement.type === 'draw') selectedElement.tool = tool;
}

function updateDrawScale() {
  if (!selectedElement || selectedElement.type !== 'draw') return;
  const scale = parseInt(document.getElementById('drawScale').value) / 100;
  document.getElementById('drawScaleVal').textContent = Math.round(scale * 100);
  selectedElement.width = canvasW * scale;
  selectedElement.height = canvasH * scale;
  document.getElementById('drawWidth').value = Math.round(selectedElement.width);
  document.getElementById('drawHeight').value = Math.round(selectedElement.height);
  render();
}

function toggleStyle(style, btn) {
  if (!selectedElement || selectedElement.type !== 'text') return;
  const el = selectedElement;
  btn.classList.toggle('active');
  switch(style) {
    case 'bold': el.fontWeight = el.fontWeight === '900' || el.fontWeight === 'bold' ? '700' : '900'; break;
    case 'italic': el.fontStyle = el.fontStyle === 'italic' ? 'normal' : 'italic'; break;
    case 'underline': el.textDecoration = el.textDecoration === 'underline' ? 'none' : 'underline'; break;
    case 'uppercase': el.uppercase = !el.uppercase; if (el.uppercase) el.lowercase = false; break;
    case 'lowercase': el.lowercase = !el.lowercase; if (el.lowercase) el.uppercase = false; break;
    case 'strikethrough': el.strikethrough = !el.strikethrough; break;
    case 'letter-spacing': el.letterSpacing = !el.letterSpacing; break;
  }
  measureText(el); render();
}

function setTextAlign(align, btn) {
  if (!selectedElement || selectedElement.type !== 'text') return;
  selectedElement.textAlign = align;
  document.querySelectorAll('.align-buttons .style-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  render();
}

function toggleTextShadow() {
  if (!selectedElement || selectedElement.type !== 'text') return;
  selectedElement.shadow.enabled = !selectedElement.shadow.enabled;
  document.getElementById('shadowControls').style.display = selectedElement.shadow.enabled ? 'block' : 'none';
  document.getElementById('shadowToggle').classList.toggle('active', selectedElement.shadow.enabled);
  render();
}

function toggleEffect(effect, btn) {
  if (!selectedElement || selectedElement.type !== 'text') return;
  selectedElement.effects[effect] = !selectedElement.effects[effect];
  btn.classList.toggle('active');
  render();
}

function toggleTextBg() {
  if (!selectedElement || selectedElement.type !== 'text') return;
  selectedElement.showBg = !selectedElement.showBg;
  render();
}

function adjustFontSize(delta) {
  if (!selectedElement || selectedElement.type !== 'text') return;
  selectedElement.fontSize = Math.max(8, Math.min(300, selectedElement.fontSize + delta));
  document.getElementById('fontSize').value = selectedElement.fontSize;
  measureText(selectedElement);
  render();
}

function moveText(dx, dy) {
  if (!selectedElement) return;
  selectedElement.x += dx; selectedElement.y += dy;
  updatePropertiesPanel(); render();
}

function centerText() {
  if (!selectedElement) return;
  selectedElement.x = (canvasW - selectedElement.width) / 2;
  selectedElement.y = (canvasH - selectedElement.height) / 2;
  updatePropertiesPanel(); render();
}

function measureText(el) {
  ctx.font = getTextStyle(el);
  const lines = getLines(el);
  const lineHeight = el.fontSize * el.lineHeight;
  let maxW = 0;
  lines.forEach(line => {
    const m = ctx.measureText(line);
    if (m.width > maxW) maxW = m.width;
  });
  el.width = maxW + (el.effects.outline || el.effects.stroke ? el.strokeWidth * 2 : 0);
  el.height = lines.length * lineHeight;
}

function getLines(el) {
  let text = el.text;
  if (el.uppercase) text = text.toUpperCase();
  if (el.lowercase) text = text.toLowerCase();
  return text.split('\n');
}

function getTextStyle(el) {
  return `${el.fontStyle} ${el.fontWeight} ${el.fontSize}px "${el.fontFamily}"`;
}

function render() {
  ctx.clearRect(0, 0, canvasW, canvasH);
  drawBackground();
  if (showGrid) drawGrid();
  
  const sorted = [...elements].sort((a, b) => a.zIndex - b.zIndex);
  
  sorted.forEach(el => {
    if (el.visible === false) return;
    ctx.save();
    ctx.globalAlpha = el.opacity;
    
    if (el.type === 'text') drawTextElement(el);
    else if (el.type === 'image') drawImageElement(el);
    else if (el.type === 'draw') drawDrawElement(el);
    
    if (el.selected) drawSelectionHandles(el);
    ctx.restore();
  });

  // Draw crop overlay
  if (cropMode && selectedElement?.type === 'image') {
    drawCropOverlay();
  }
}

function drawCropOverlay() {
  const el = selectedElement;
  const overlay = document.getElementById('cropOverlay');
  const rect = document.getElementById('cropRect');
  
  // Calculate canvas position relative to viewport
  const canvasRect = canvas.getBoundingClientRect();
  const scaleX = canvasRect.width / canvasW;
  const scaleY = canvasRect.height / canvasH;
  
  // Crop rect in canvas coordinates
  const cx = el.x * scaleX;
  const cy = el.y * scaleY;
  const cw = el.width * scaleX;
  const ch = el.height * scaleY;
  
  // Current crop values in pixels
  const cropX = parseInt(document.getElementById('cropX').value) || 0;
  const cropY = parseInt(document.getElementById('cropY').value) || 0;
  const cropW = parseInt(document.getElementById('cropW').value) || cw;
  const cropH = parseInt(document.getElementById('cropH').value) || ch;
  
  overlay.style.display = 'block';
  rect.style.display = 'block';
  
  rect.style.left = (cx + cropX) + 'px';
  rect.style.top = (cy + cropY) + 'px';
  rect.style.width = cropW + 'px';
  rect.style.height = cropH + 'px';
}

function drawBackground() {
  if (bgType === 'solid') {
    ctx.fillStyle = document.getElementById('bgColor').value;
    ctx.fillRect(0, 0, canvasW, canvasH);
  } else if (bgType === 'gradient') {
    let grad;
    const c1 = document.getElementById('gradColor1').value;
    const c2 = document.getElementById('gradColor2').value;
    const c3 = document.getElementById('gradColor3').value;
    if (gradDir === 'radial') {
      grad = ctx.createRadialGradient(canvasW/2, canvasH/2, 0, canvasW/2, canvasH/2, Math.max(canvasW, canvasH)/2);
    } else {
      let x1=0,y1=0,x2=canvasW,y2=canvasH;
      switch(gradDir) {
        case 'to right': x2=canvasW; y1=y2=canvasH/2; break;
        case 'to left': x1=canvasW; x2=0; y1=y2=canvasH/2; break;
        case 'to bottom': y2=canvasH; x1=x2=canvasW/2; break;
        case 'to top': y1=canvasH; y2=0; x1=x2=canvasW/2; break;
        case 'to bottom left': x1=canvasW; x2=0; break;
        case 'to top right': y1=canvasH; y2=0; break;
        case 'to top left': x1=canvasW; x2=0; y1=canvasH; y2=0; break;
        case '45deg': x1=0; y1=canvasH; x2=canvasW; y2=0; break;
        case '135deg': x1=0; y1=0; x2=canvasW; y2=canvasH; break;
      }
      grad = ctx.createLinearGradient(x1,y1,x2,y2);
    }
    grad.addColorStop(0,c1); grad.addColorStop(0.5,c2); grad.addColorStop(1,c3);
    ctx.fillStyle = grad;
    ctx.fillRect(0,0,canvasW,canvasH);
    document.getElementById('gradientPreview').style.background = gradDir === 'radial' ? `radial-gradient(circle, ${c1}, ${c2}, ${c3})` : `linear-gradient(${gradDir}, ${c1}, ${c2}, ${c3})`;
  } else if (bgType === 'image' && bgImage) {
    drawFittedImage(bgImage, document.getElementById('bgFitMode').value, 0, 0, canvasW, canvasH);
  } else if (bgType === 'image' && !bgImage) {
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(0, 0, canvasW, canvasH);
  }
}

function drawFittedImage(img, mode, x, y, w, h) {
  const imgRatio = img.width / img.height, boxRatio = w / h;
  let dx, dy, dw, dh;
  switch(mode) {
    case 'cover':
      if (imgRatio > boxRatio) { dh = h; dw = h * imgRatio; } else { dw = w; dh = w / imgRatio; }
      dx = x + (w - dw) / 2; dy = y + (h - dh) / 2; break;
    case 'contain':
      if (imgRatio > boxRatio) { dw = w; dh = w / imgRatio; } else { dh = h; dw = h * imgRatio; }
      dx = x + (w - dw) / 2; dy = y + (h - dh) / 2; break;
    case 'stretch': dx = x; dy = y; dw = w; dh = h; break;
    case 'center':
      dw = img.width; dh = img.height;
      const sc = Math.min(w / dw, h / dh, 1);
      dw *= sc; dh *= sc;
      dx = x + (w - dw) / 2; dy = y + (h - dh) / 2; break;
    case 'tile':
      ctx.fillStyle = ctx.createPattern(img, 'repeat');
      ctx.fillRect(x, y, w, h); return;
  }
  ctx.drawImage(img, dx, dy, dw, dh);
}

function drawTextElement(el) {
  const lines = getLines(el);
  const lineHeight = el.fontSize * el.lineHeight;
  ctx.font = getTextStyle(el);
  ctx.textAlign = el.textAlign;
  ctx.textBaseline = 'top';
  let renderX = el.x, renderY = el.y;
  if (el.showBg) {
    const totalH = lines.length * lineHeight;
    let bgX = renderX, bgW = el.width;
    if (el.textAlign === 'center') bgX = renderX - el.width / 2;
    else if (el.textAlign === 'right') bgX = renderX - el.width;
    ctx.fillStyle = el.bgColor;
    ctx.fillRect(bgX, renderY, bgW, totalH);
  }
  lines.forEach((line, i) => {
    let drawX = renderX;
    const drawY = renderY + i * lineHeight;
    if (el.textAlign === 'center') drawX = renderX + el.width / 2;
    else if (el.textAlign === 'right') drawX = renderX + el.width;
    ctx.save();
    if (el.shadow.enabled) {
      ctx.shadowColor = el.shadow.color;
      ctx.shadowBlur = el.shadow.blur;
      ctx.shadowOffsetX = el.shadow.x;
      ctx.shadowOffsetY = el.shadow.y;
    }
    if (el.effects['3d']) {
      ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 4; ctx.shadowOffsetY = 4;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillText(line, drawX + 4, drawY + 4);
      ctx.shadowColor = 'rgba(0,0,0,0.3)';
      ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 2;
      ctx.fillText(line, drawX + 2, drawY + 2);
      ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
    }
    if (el.effects.glow || el.effects.neon) {
      const glowSize = el.effects.neon ? el.glowSize * 2 : el.glowSize;
      ctx.shadowColor = el.glowColor;
      ctx.shadowBlur = glowSize;
      ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
    }
    if (el.effects['gradient-text']) {
      const grad = ctx.createLinearGradient(drawX - el.width/2, drawY, drawX + el.width/2, drawY);
      grad.addColorStop(0, el.color); grad.addColorStop(1, el.textGradColor2);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = el.color;
    }
    if (el.letterSpacing) drawTextWithSpacing(ctx, line, drawX, drawY, el);
    else ctx.fillText(line, drawX, drawY);
    if (el.textDecoration === 'underline') {
      const m = ctx.measureText(line);
      let ux = drawX;
      if (el.textAlign === 'center') ux = drawX - m.width/2;
      else if (el.textAlign === 'right') ux = drawX - m.width;
      ctx.strokeStyle = el.color; ctx.lineWidth = Math.max(1, el.fontSize / 20);
      ctx.beginPath(); ctx.moveTo(ux, drawY + el.fontSize + 2);
      ctx.lineTo(ux + m.width, drawY + el.fontSize + 2); ctx.stroke();
    }
    if (el.strikethrough) {
      const m = ctx.measureText(line);
      let sx = drawX;
      if (el.textAlign === 'center') sx = drawX - m.width/2;
      else if (el.textAlign === 'right') sx = drawX - m.width;
      ctx.strokeStyle = el.color; ctx.lineWidth = Math.max(1, el.fontSize / 20);
      ctx.beginPath(); ctx.moveTo(sx, drawY + el.fontSize * 0.5);
      ctx.lineTo(sx + m.width, drawY + el.fontSize * 0.5); ctx.stroke();
    }
    if (el.effects.outline || el.effects.stroke) {
      ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
      ctx.strokeStyle = el.strokeColor;
      ctx.lineWidth = el.strokeWidth;
      ctx.lineJoin = 'round';
      if (el.letterSpacing) drawTextStrokeWithSpacing(ctx, line, drawX, drawY, el);
      else ctx.strokeText(line, drawX, drawY);
    }
    ctx.restore();
  });
}

function drawTextWithSpacing(ctx, text, x, y, el) {
  const spacing = el.letterSpacingValue || 2;
  const chars = text.split('');
  let currentX = x;
  if (el.textAlign === 'center') {
    const tw = chars.reduce((s, c) => s + ctx.measureText(c).width + spacing, 0) - spacing;
    currentX = x - tw / 2;
  } else if (el.textAlign === 'right') {
    const tw = chars.reduce((s, c) => s + ctx.measureText(c).width + spacing, 0) - spacing;
    currentX = x - tw;
  }
  chars.forEach(ch => { ctx.fillText(ch, currentX, y); currentX += ctx.measureText(ch).width + spacing; });
}

function drawTextStrokeWithSpacing(ctx, text, x, y, el) {
  const spacing = el.letterSpacingValue || 2;
  const chars = text.split('');
  let currentX = x;
  if (el.textAlign === 'center') {
    const tw = chars.reduce((s, c) => s + ctx.measureText(c).width + spacing, 0) - spacing;
    currentX = x - tw / 2;
  } else if (el.textAlign === 'right') {
    const tw = chars.reduce((s, c) => s + ctx.measureText(c).width + spacing, 0) - spacing;
    currentX = x - tw;
  }
  chars.forEach(ch => { ctx.strokeText(ch, currentX, y); currentX += ctx.measureText(ch).width + spacing; });
}

function drawImageElement(el) {
  ctx.save();
  const cx = el.x + el.width / 2, cy = el.y + el.height / 2;
  ctx.translate(cx, cy);
  ctx.rotate(el.rotation * Math.PI / 180);
  if (el.flipH) ctx.scale(-1, 1);
  if (el.flipV) ctx.scale(1, -1);
  ctx.translate(-cx, -cy);
  if (el.shadow) {
    ctx.shadowColor = el.shadowColor || '#000000';
    ctx.shadowBlur = el.shadowBlur || 10;
    ctx.shadowOffsetX = el.shadowX || 5;
    ctx.shadowOffsetY = el.shadowY || 5;
  }
  if (el.radius > 0) {
    ctx.beginPath();
    ctx.roundRect(el.x, el.y, el.width, el.height, el.radius);
    ctx.clip();
  }
  if (el.image) {
    ctx.drawImage(el.image, el.x, el.y, el.width, el.height);
    if (el.borderWidth > 0) {
      ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
      ctx.strokeStyle = el.borderColor || '#ffffff';
      ctx.lineWidth = el.borderWidth;
      ctx.strokeRect(el.x, el.y, el.width, el.height);
    }
  }
  ctx.restore();
}

function drawDrawElement(el) {
  if (!el.pathCanvas) return;
  ctx.save();
  ctx.drawImage(el.pathCanvas, el.x, el.y, el.width, el.height);
  ctx.restore();
}

function drawSelectionHandles(el) {
  ctx.save();
  ctx.strokeStyle = '#e94560'; ctx.lineWidth = 2;
  let x = el.x, y = el.y, w = el.width, h = el.height;
  if (el.type === 'draw' && el.pathBounds) {
    x = el.x; y = el.y; w = el.width; h = el.height;
  }
  if (el.rotation !== 0) {
    const cx = el.x + el.width/2, cy = el.y + el.height/2;
    ctx.translate(cx, cy); ctx.rotate(el.rotation * Math.PI / 180);
    ctx.translate(-cx, -cy);
  }
  ctx.strokeRect(x, y, w, h);
  const handles = [[x,y],[x+w,y],[x,y+h],[x+w,y+h]];
  handles.forEach(([hx,hy]) => {
    ctx.fillStyle = '#e94560';
    ctx.beginPath(); ctx.arc(hx, hy, 5, 0, Math.PI*2); ctx.fill();
    ctx.strokeStyle = 'white'; ctx.lineWidth = 2; ctx.stroke();
  });
  ctx.restore();
}

function drawGrid() {
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 1;
  for (let x = 0; x <= canvasW; x += 50) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvasH); ctx.stroke();
  }
  for (let y = 0; y <= canvasH; y += 50) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvasW, y); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(233,69,96,0.3)'; ctx.setLineDash([5,5]);
  ctx.beginPath(); ctx.moveTo(canvasW/2, 0); ctx.lineTo(canvasW/2, canvasH); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, canvasH/2); ctx.lineTo(canvasW, canvasH/2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

// ==================== DRAWING ====================
function getDrawCoords(e) {
  const rect = drawCanvas.getBoundingClientRect();
  const scaleX = canvasW / rect.width;
  const scaleY = canvasH / rect.height;
  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;
  return { x: (clientX - rect.left) * scaleX, y: (clientY - rect.top) * scaleY };
}

function onDrawStart(e) {
  if (currentTool !== 'draw') return;
  e.preventDefault();
  isDrawing = true;
  const {x, y} = getDrawCoords(e);
  lastDrawX = x; lastDrawY = y;
  drawCtx.beginPath(); drawCtx.moveTo(x, y);
  if (activeDrawElement) {
    activeDrawElement.x = 0; activeDrawElement.y = 0;
    activeDrawElement.width = canvasW; activeDrawElement.height = canvasH;
    activeDrawElement.opacity = 1;
    activeDrawElement.drawColor = drawColor;
    activeDrawElement.drawSize = drawSize;
    activeDrawElement.tool = drawTool;
  }
}

function onDrawMove(e) {
  if (!isDrawing || currentTool !== 'draw') return;
  e.preventDefault();
  const {x, y} = getDrawCoords(e);
  drawCtx.lineWidth = drawSize;
  drawCtx.lineCap = 'round'; drawCtx.lineJoin = 'round';
  if (drawTool === 'eraser') {
    drawCtx.globalCompositeOperation = 'destination-out';
    drawCtx.strokeStyle = 'rgba(0,0,0,1)';
  } else {
    drawCtx.globalCompositeOperation = 'source-over';
    drawCtx.strokeStyle = drawColor;
  }
  drawCtx.beginPath();
  drawCtx.moveTo(lastDrawX, lastDrawY);
  drawCtx.lineTo(x, y);
  drawCtx.stroke();
  lastDrawX = x; lastDrawY = y;
  if (activeDrawElement) calculateDrawBounds();
  render();
}

function onDrawEnd(e) {
  if (!isDrawing) return;
  isDrawing = false;
  drawCtx.beginPath();
  if (activeDrawElement) {
    const pathCanvas = document.createElement('canvas');
    pathCanvas.width = canvasW; pathCanvas.height = canvasH;
    const pathCtx = pathCanvas.getContext('2d');
    pathCtx.drawImage(drawCanvas, 0, 0);
    activeDrawElement.pathCanvas = pathCanvas;
    calculateDrawBounds();
    saveHistory();
    updatePropertiesPanel();
  }
  render();
}

function onTouchDrawStart(e) { e.preventDefault(); onDrawStart(e); }
function onTouchDrawMove(e) { e.preventDefault(); onDrawMove(e); }

function calculateDrawBounds() {
  if (!activeDrawElement) return;
  const imageData = drawCtx.getImageData(0, 0, canvasW, canvasH);
  const data = imageData.data;
  let minX = canvasW, minY = canvasH, maxX = 0, maxY = 0;
  let hasContent = false;
  for (let y = 0; y < canvasH; y++) {
    for (let x = 0; x < canvasW; x++) {
      const idx = (y * canvasW + x) * 4;
      if (data[idx + 3] > 0) {
        if (x < minX) minX = x; if (y < minY) minY = y;
        if (x > maxX) maxX = x; if (y > maxY) maxY = y;
        hasContent = true;
      }
    }
  }
  if (hasContent) {
    activeDrawElement.pathBounds = { minX, minY, maxX, maxY };
    activeDrawElement.x = minX; activeDrawElement.y = minY;
    activeDrawElement.width = maxX - minX; activeDrawElement.height = maxY - minY;
  }
}

function finishDrawing() {
  setTool('select');
  showToast('Drawing complete! You can now move, resize, or delete it.');
}

function clearDrawing() {
  if (drawCtx) {
    drawCtx.clearRect(0, 0, canvasW, canvasH);
    if (activeDrawElement) {
      activeDrawElement.pathCanvas = null;
      activeDrawElement.pathBounds = null;
    }
    render();
    showToast('Drawing cleared');
  }
}

function toggleEraser() {
  drawTool = drawTool === 'eraser' ? 'brush' : 'eraser';
  document.getElementById('eraserBtn').classList.toggle('active', drawTool === 'eraser');
  setDrawTool(drawTool);
  showToast(drawTool === 'eraser' ? 'Eraser mode' : 'Brush mode');
}

// ==================== CROP ====================
function toggleCropMode() {
  if (!selectedElement || selectedElement.type !== 'image') return;
  cropMode = !cropMode;
  const btn = document.getElementById('cropToggleBtn');
  const controls = document.getElementById('cropControls');
  
  if (cropMode) {
    btn.textContent = '✂️ Stop Crop';
    controls.style.display = 'block';
    // Initialize crop rect to image bounds
    const el = selectedElement;
    document.getElementById('cropX').value = 0;
    document.getElementById('cropY').value = 0;
    document.getElementById('cropW').value = el.width;
    document.getElementById('cropH').value = el.height;
    showToast('Drag crop handles or adjust values, then click Apply');
  } else {
    btn.textContent = '🔲 Start Crop';
    controls.style.display = 'none';
    document.getElementById('cropOverlay').style.display = 'none';
    document.getElementById('cropRect').style.display = 'none';
  }
  render();
}

function updateCropFromInputs() {
  if (!selectedElement || selectedElement.type !== 'image' || !cropMode) return;
  const el = selectedElement;
  let x = parseInt(document.getElementById('cropX').value) || 0;
  let y = parseInt(document.getElementById('cropY').value) || 0;
  let w = parseInt(document.getElementById('cropW').value) || el.width;
  let h = parseInt(document.getElementById('cropH').value) || el.height;
  
  // Clamp to image bounds
  x = Math.max(0, Math.min(x, el.width - 10));
  y = Math.max(0, Math.min(y, el.height - 10));
  w = Math.max(10, Math.min(w, el.width - x));
  h = Math.max(10, Math.min(h, el.height - y));
  
  document.getElementById('cropX').value = x;
  document.getElementById('cropY').value = y;
  document.getElementById('cropW').value = w;
  document.getElementById('cropH').value = h;
  
  render();
}

function onCropStart(e) {
  if (!cropMode) return;
  isCropping = true;
  const rect = document.getElementById('cropRect');
  const canvasRect = canvas.getBoundingClientRect();
  cropStart.x = e.clientX - canvasRect.left - parseInt(rect.style.left);
  cropStart.y = e.clientY - canvasRect.top - parseInt(rect.style.top);
  e.stopPropagation();
}

function onCropTouchStart(e) {
  if (!cropMode) return;
  e.preventDefault();
  isCropping = true;
  const rect = document.getElementById('cropRect');
  const canvasRect = canvas.getBoundingClientRect();
  const touch = e.touches[0];
  cropStart.x = touch.clientX - canvasRect.left - parseInt(rect.style.left);
  cropStart.y = touch.clientY - canvasRect.top - parseInt(rect.style.top);
  e.stopPropagation();
}

// Global mouse move for crop drag
document.addEventListener('mousemove', (e) => {
  if (!isCropping || !cropMode || !selectedElement || selectedElement.type !== 'image') return;
  const canvasRect = canvas.getBoundingClientRect();
  const scaleX = canvasW / canvasRect.width;
  const scaleY = canvasH / canvasRect.height;
  
  const mx = (e.clientX - canvasRect.left - cropStart.x) * scaleX;
  const my = (e.clientY - canvasRect.top - cropStart.y) * scaleY;
  
  const el = selectedElement;
  let newX = Math.max(0, Math.min(mx, el.width - 10));
  let newY = Math.max(0, Math.min(my, el.height - 10));
  
  document.getElementById('cropX').value = Math.round(newX);
  document.getElementById('cropY').value = Math.round(newY);
  render();
});

document.addEventListener('touchmove', (e) => {
  if (!isCropping || !cropMode || !selectedElement || selectedElement.type !== 'image') return;
  e.preventDefault();
  const touch = e.touches[0];
  const canvasRect = canvas.getBoundingClientRect();
  const scaleX = canvasW / canvasRect.width;
  const scaleY = canvasH / canvasRect.height;
  
  const mx = (touch.clientX - canvasRect.left - cropStart.x) * scaleX;
  const my = (touch.clientY - canvasRect.top - cropStart.y) * scaleY;
  
  const el = selectedElement;
  let newX = Math.max(0, Math.min(mx, el.width - 10));
  let newY = Math.max(0, Math.min(my, el.height - 10));
  
  document.getElementById('cropX').value = Math.round(newX);
  document.getElementById('cropY').value = Math.round(newY);
  render();
});

document.addEventListener('mouseup', () => { if (isCropping) isCropping = false; });
document.addEventListener('touchend', () => { if (isCropping) isCropping = false; });

function applyCrop() {
  if (!selectedElement || selectedElement.type !== 'image' || !cropMode) return;
  const el = selectedElement;
  const x = parseInt(document.getElementById('cropX').value) || 0;
  const y = parseInt(document.getElementById('cropY').value) || 0;
  let w = parseInt(document.getElementById('cropW').value) || el.width;
  let h = parseInt(document.getElementById('cropH').value) || el.height;
  
  if (w < 10 || h < 10) {
    showToast('Crop area too small');
    return;
  }
  
  // Create cropped image
  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = w;
  tempCanvas.height = h;
  const tempCtx = tempCanvas.getContext('2d');
  
  // Draw cropped portion
  tempCtx.drawImage(el.image, x, y, w, h, 0, 0, w, h);
  
  // Create new image
  const newImg = new Image();
  newImg.onload = () => {
    el.image = newImg;
    el.originalWidth = w;
    el.originalHeight = h;
    el.originalAspect = w / h;
    el.width = w;
    el.height = h;
    el.x = el.x + x;
    el.y = el.y + y;
    
    // Update UI
    document.getElementById('imgWidth').value = Math.round(w);
    document.getElementById('imgHeight').value = Math.round(h);
    document.getElementById('imgX').value = Math.round(el.x);
    document.getElementById('imgY').value = Math.round(el.y);
    
    cancelCrop();
    render();
    saveHistory();
    updatePropertiesPanel();
    showToast('Image cropped successfully!');
  };
  newImg.src = tempCanvas.toDataURL();
}

function cancelCrop() {
  cropMode = false;
  isCropping = false;
  document.getElementById('cropOverlay').style.display = 'none';
  document.getElementById('cropRect').style.display = 'none';
  document.getElementById('cropControls').style.display = 'none';
  document.getElementById('cropToggleBtn').textContent = '🔲 Start Crop';
  if (selectedElement && selectedElement.type === 'image') {
    updatePropertiesPanel();
  }
  render();
}

// ==================== MOUSE EVENTS ====================
function getCanvasCoords(e) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvasW / rect.width;
  const scaleY = canvasH / rect.height;
  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;
  return { x: (clientX - rect.left) * scaleX, y: (clientY - rect.top) * scaleY };
}

function hitTest(mx, my) {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (el.visible === false) continue;
    if (el.type === 'text') {
      const lines = getLines(el);
      const lineHeight = el.fontSize * el.lineHeight;
      const totalH = lines.length * lineHeight;
      const padding = 10;
      if (mx >= el.x - padding && mx <= el.x + el.width + padding && my >= el.y - padding && my <= el.y + totalH + padding) return el;
    } else if (el.type === 'image') {
      if (mx >= el.x && mx <= el.x + el.width && my >= el.y && my <= el.y + el.height) return el;
    } else if (el.type === 'draw' && el.pathBounds) {
      const padding = 10;
      if (mx >= el.x - padding && mx <= el.x + el.width + padding && my >= el.y - padding && my <= el.y + el.height + padding) return el;
    }
  }
  return null;
}

function onMouseDown(e) {
  if (currentTool === 'draw' || cropMode) return;
  const {x, y} = getCanvasCoords(e);
  const hit = hitTest(x, y);
  if (hit) {
    selectElement(hit);
    isDragging = true;
    dragOffsetX = x - hit.x;
    dragOffsetY = y - hit.y;
  } else deselectAll();
}

function onMouseMove(e) {
  if (!isDragging || !selectedElement || cropMode) return;
  e.preventDefault();
  const {x, y} = getCanvasCoords(e);
  selectedElement.x = x - dragOffsetX;
  selectedElement.y = y - dragOffsetY;
  updatePropertiesPanel();
  render();
}

function onMouseUp(e) {
  if (isDragging && selectedElement) saveHistory();
  isDragging = false;
}

function onTouchStart(e) {
  e.preventDefault();
  onMouseDown({clientX: e.touches[0].clientX, clientY: e.touches[0].clientY});
}

function onTouchMove(e) {
  e.preventDefault();
  onMouseMove({clientX: e.touches[0].clientX, clientY: e.touches[0].clientY, preventDefault:()=>{}});
}

function setBgType(type) {
  bgType = type;
  document.getElementById('bg-solid-options').style.display = type === 'solid' ? 'block' : 'none';
  document.getElementById('bg-gradient-options').style.display = type === 'gradient' ? 'block' : 'none';
  document.getElementById('bg-image-options').style.display = type === 'image' ? 'block' : 'none';
  document.getElementById('bg-solid').classList.toggle('active', type === 'solid');
  document.getElementById('bg-gradient').classList.toggle('active', type === 'gradient');
  document.getElementById('bg-image').classList.toggle('active', type === 'image');
  render();
}

function updateBackground() { render(); }
function setBgColor(color) {
  document.getElementById('bgColor').value = color;
  document.getElementById('bgColorHex').value = color;
  render();
}
function updateBgFromHex() {
  const hex = document.getElementById('bgColorHex').value;
  if (/^#[0-9A-Fa-f]{6}$/.test(hex)) {
    document.getElementById('bgColor').value = hex;
    render();
  }
}
function setGradDir(dir, btn) {
  gradDir = dir;
  document.querySelectorAll('.dir-btn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  render();
}
function loadBgImage(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => { bgImage = img; render(); showToast('Background image loaded'); };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function setSize(w, h, name, btn) {
  canvasW = w; canvasH = h;
  document.getElementById('canvasWidth').value = w;
  document.getElementById('canvasHeight').value = h;
  document.querySelectorAll('.panel-content .size-preset').forEach(p => p.classList.remove('active'));
  if (btn) btn.classList.add('active');
  canvas.width = canvasW; canvas.height = canvasH;
  drawCanvas.width = canvasW; drawCanvas.height = canvasH;
  elements.forEach(el => { el.x = Math.min(el.x, canvasW - 50); el.y = Math.min(el.y, canvasH - 50); });
  updateOutputSize(); fitCanvasToView(); render();
  showToast(`Canvas size: ${w} × ${h} (${name})`);
}

function resizeCanvas() {
  canvasW = parseInt(document.getElementById('canvasWidth').value) || 1280;
  canvasH = parseInt(document.getElementById('canvasHeight').value) || 720;
  canvas.width = canvasW; canvas.height = canvasH;
  drawCanvas.width = canvasW; drawCanvas.height = canvasH;
  updateOutputSize(); fitCanvasToView(); render();
}

function openCoverBannerModal() { document.getElementById('coverBannerModal').classList.add('active'); }
function closeCoverBannerModal() { document.getElementById('coverBannerModal').classList.remove('active'); }

function setCoverSize(width, height, name, btn) {
  document.querySelectorAll('#coverBannerModal .size-preset').forEach(p => p.classList.remove('active'));
  if (btn) btn.classList.add('active');
  setSize(width, height, name, null);
  closeCoverBannerModal();
}

function setCustomCoverSize() {
  const w = parseInt(document.getElementById('customCoverWidth').value);
  const h = parseInt(document.getElementById('customCoverHeight').value);
  if (w && h) setCoverSize(w, h, 'Custom Size', null);
  else showToast('Please enter valid dimensions', 'error');
}

function addCustomFont() {
  const name = document.getElementById('customFontName').value.trim();
  if (!name) { showToast('Please enter a font name'); return; }
  if (customFonts.includes(name)) { showToast('Font already added'); return; }
  customFonts.push(name);
  let optgroup = document.getElementById('fontFamily').querySelector('optgroup[label="Custom Fonts"]');
  if (!optgroup) { optgroup = document.createElement('optgroup'); optgroup.label = 'Custom Fonts'; document.getElementById('fontFamily').appendChild(optgroup); }
  const option = document.createElement('option');
  option.value = name; option.textContent = name;
  optgroup.appendChild(option);
  document.getElementById('customFontName').value = '';
  updateCustomFontList();
  showToast(`Font "${name}" added`);
}

function removeCustomFont(name) {
  customFonts = customFonts.filter(f => f !== name);
  const option = document.querySelector(`#fontFamily option[value="${name}"]`);
  if (option) option.remove();
  updateCustomFontList();
  showToast(`Font "${name}" removed`);
}

function updateCustomFontList() {
  document.getElementById('customFontList').innerHTML = customFonts.map(f =>
    `<div style="display:flex;justify-content:space-between;padding:4px 8px;background:var(--bg-primary);border-radius:4px;margin-bottom:2px;font-size:12px;">
      <span style="font-family:'${f}'">${f}</span>
      <button class="layer-action-btn" onclick="removeCustomFont('${f}')">✕</button>
    </div>`
  ).join('');
}

function updateLayersList() {
  const list = document.getElementById('layersList');
  if (elements.length === 0) {
    list.innerHTML = '<div style="text-align:center;padding:20px;color:var(--text-muted);font-size:30px;">📑<br><small>No layers yet</small></div>';
    return;
  }
  list.innerHTML = elements.slice().reverse().map(el => {
    let icon = el.type === 'text' ? 'T' : el.type === 'image' ? '🖼️' : '✏️';
    let name = el.type === 'text' ? el.text.substring(0, 20) : el.type === 'image' ? 'Image' : 'Drawing';
    return `<div class="layer-item ${el.selected ? 'active' : ''}" onclick="selectElementById(${el.id})">
      <span class="layer-icon">${icon}</span>
      <span class="layer-name">${name}</span>
      <div class="layer-actions">
        <button class="layer-action-btn" onclick="event.stopPropagation();toggleLayerVisibility(${el.id})">${el.visible !== false ? '👁️' : '🚫'}</button>
        <button class="layer-action-btn" onclick="event.stopPropagation();deleteElementById(${el.id})">🗑️</button>
      </div>
    </div>`;
  }).join('');
}

function selectElementById(id) {
  const el = elements.find(e => e.id === id);
  if (el) selectElement(el);
}

function toggleLayerVisibility(id) {
  const el = elements.find(e => e.id === id);
  if (el) {
    el.visible = el.visible === false ? true : false;
    el.opacity = el.visible === false ? 0 : (el.savedOpacity || 1);
    if (el.visible !== false) el.savedOpacity = el.opacity;
    render(); updateLayersList();
  }
}

function deleteElementById(id) {
  elements = elements.filter(e => e.id !== id);
  if (selectedElement && selectedElement.id === id) selectedElement = null;
  saveHistory(); render(); updateLayersList();
}

function fitCanvasToView() {
  const area = document.getElementById('canvasArea');
  const maxW = area.clientWidth - 40, maxH = area.clientHeight - 40;
  zoomLevel = Math.min(maxW / canvasW, maxH / canvasH, 1);
  applyZoom();
}

function applyZoom() {
  document.getElementById('canvasWrapper').style.transform = `scale(${zoomLevel})`;
  document.getElementById('canvasWrapper').style.transformOrigin = 'center center';
}

function zoomIn() { zoomLevel = Math.min(zoomLevel + 0.1, 3); applyZoom(); }
function zoomOut() { zoomLevel = Math.max(zoomLevel - 0.1, 0.1); applyZoom(); }
function zoomReset() { fitCanvasToView(); }
function toggleGrid() { showGrid = !showGrid; render(); showToast(showGrid ? 'Grid enabled' : 'Grid disabled'); }

function saveHistory() {
  if (historyIndex < history.length - 1) history = history.slice(0, historyIndex + 1);
  history.push(JSON.stringify(elements.map(el => { const c = {...el}; if (c.image) c.image = null; if (c.pathCanvas) c.pathCanvas = null; return c; })));
  if (history.length > 50) history.shift();
  historyIndex = history.length - 1;
}

function undoAction() {
  if (historyIndex > 0) { historyIndex--; restoreState(history[historyIndex]); showToast('Undo'); }
}

function redoAction() {
  if (historyIndex < history.length - 1) { historyIndex++; restoreState(history[historyIndex]); showToast('Redo'); }
}

function restoreState(json) {
  const state = JSON.parse(json);
  state.forEach(saved => {
    const current = elements.find(e => e.id === saved.id);
    if (current && current.image) saved.image = current.image;
    if (current && current.pathCanvas) saved.pathCanvas = current.pathCanvas;
  });
  elements = state; selectedElement = null; render(); updateLayersList();
}

function exportHD() { exportThumbnail(2); }
function exportStandard() { exportThumbnail(parseInt(document.getElementById('exportScale').value)); }

function exportThumbnail(scale) {
  const format = document.getElementById('exportFormat').value;
  const quality = parseInt(document.getElementById('exportQuality').value) / 100;
  const progress = document.getElementById('exportProgress');
  const progressBar = document.getElementById('exportProgressBar');
  progress.classList.add('active'); progressBar.style.width = '30%';

  const offCanvas = document.createElement('canvas');
  offCanvas.width = canvasW * scale; offCanvas.height = canvasH * scale;
  const offCtx = offCanvas.getContext('2d');
  offCtx.scale(scale, scale);

  drawBackgroundOnCtx(offCtx);
  const sorted = [...elements].sort((a, b) => a.zIndex - b.zIndex);
  sorted.forEach(el => {
    if (el.visible === false) return;
    offCtx.save(); offCtx.globalAlpha = el.opacity;
    if (el.type === 'text') drawTextOnCtx(offCtx, el);
    else if (el.type === 'image') drawImageOnCtx(offCtx, el);
    else if (el.type === 'draw') {
      if (el.pathCanvas) offCtx.drawImage(el.pathCanvas, el.x, el.y, el.width, el.height);
    }
    offCtx.restore();
  });

  progressBar.style.width = '70%';
  setTimeout(() => {
    let mimeType = 'image/png', ext = 'png';
    if (format === 'jpeg') { mimeType = 'image/jpeg'; ext = 'jpg'; }
    else if (format === 'webp') { mimeType = 'image/webp'; ext = 'webp'; }
    const dataUrl = offCanvas.toDataURL(mimeType, quality);
    const link = document.createElement('a');
    link.download = `thumbnail_${canvasW}x${canvasH}_${scale}x.${ext}`;
    link.href = dataUrl; link.click();
    progressBar.style.width = '100%';
    setTimeout(() => { progress.classList.remove('active'); progressBar.style.width = '0%'; }, 500);
    showToast(`✅ Saved! ${offCanvas.width}×${offCanvas.height}`);
  }, 200);
}

function drawBackgroundOnCtx(c) {
  if (bgType === 'solid') { c.fillStyle = document.getElementById('bgColor').value; c.fillRect(0, 0, canvasW, canvasH); }
  else if (bgType === 'gradient') {
    let grad;
    const c1 = document.getElementById('gradColor1').value, c2 = document.getElementById('gradColor2').value, c3 = document.getElementById('gradColor3').value;
    if (gradDir === 'radial') { grad = c.createRadialGradient(canvasW/2, canvasH/2, 0, canvasW/2, canvasH/2, Math.max(canvasW, canvasH)/2); }
    else {
      let x1=0,y1=0,x2=canvasW,y2=canvasH;
      switch(gradDir) {
        case 'to right': x2=canvasW; y1=y2=canvasH/2; break;
        case 'to left': x1=canvasW; x2=0; y1=y2=canvasH/2; break;
        case 'to bottom': y2=canvasH; x1=x2=canvasW/2; break;
        case 'to top': y1=canvasH; y2=0; x1=x2=canvasW/2; break;
        case 'to bottom left': x1=canvasW; x2=0; break;
        case 'to top right': y1=canvasH; y2=0; break;
        case 'to top left': x1=canvasW; x2=0; y1=canvasH; y2=0; break;
        case '45deg': x1=0; y1=canvasH; x2=canvasW; y2=0; break;
        case '135deg': x1=0; y1=0; x2=canvasW; y2=canvasH; break;
      }
      grad = c.createLinearGradient(x1,y1,x2,y2);
    }
    grad.addColorStop(0,c1); grad.addColorStop(0.5,c2); grad.addColorStop(1,c3);
    c.fillStyle = grad; c.fillRect(0,0,canvasW,canvasH);
  } else if (bgType === 'image' && bgImage) {
    drawFittedImageCtx(c, bgImage, document.getElementById('bgFitMode').value, 0, 0, canvasW, canvasH);
  } else { c.fillStyle = '#1a1a2e'; c.fillRect(0,0,canvasW,canvasH); }
}

function drawFittedImageCtx(c, img, mode, x, y, w, h) {
  const imgRatio = img.width/img.height, boxRatio = w/h;
  let dx,dy,dw,dh;
  switch(mode) {
    case 'cover': if(imgRatio>boxRatio){dh=h;dw=h*imgRatio;}else{dw=w;dh=w/imgRatio;} dx=x+(w-dw)/2; dy=y+(h-dh)/2; break;
    case 'contain': if(imgRatio>boxRatio){dw=w;dh=w/imgRatio;}else{dh=h;dw=h*imgRatio;} dx=x+(w-dw)/2; dy=y+(h-dh)/2; break;
    case 'stretch': dx=x;dy=y;dw=w;dh=h; break;
    case 'center': dw=img.width;dh=img.height; const sc=Math.min(w/dw,h/dh,1); dw*=sc;dh*=sc; dx=x+(w-dw)/2;dy=y+(h-dh)/2; break;
    case 'tile': c.fillStyle=c.createPattern(img,'repeat'); c.fillRect(x,y,w,h); return;
  }
  c.drawImage(img,dx,dy,dw,dh);
}

function drawTextOnCtx(c, el) {
  const lines = getLines(el), lineHeight = el.fontSize * el.lineHeight;
  c.font = getTextStyle(el); c.textAlign = el.textAlign; c.textBaseline = 'top';
  let rx = el.x, ry = el.y;
  if (el.showBg) {
    const th = lines.length * lineHeight;
    let bx = rx, bw = el.width;
    if (el.textAlign === 'center') bx = rx - el.width/2;
    else if (el.textAlign === 'right') bx = rx - el.width;
    c.fillStyle = el.bgColor; c.fillRect(bx, ry, bw, th);
  }
  lines.forEach((line, i) => {
    let dx = rx; const dy = ry + i * lineHeight;
    if (el.textAlign === 'center') dx = rx + el.width/2;
    else if (el.textAlign === 'right') dx = rx + el.width;
    c.save();
    if (el.shadow.enabled) { c.shadowColor=el.shadow.color; c.shadowBlur=el.shadow.blur; c.shadowOffsetX=el.shadow.x; c.shadowOffsetY=el.shadow.y; }
    if (el.effects['3d']) { c.shadowColor='rgba(0,0,0,0.5)'; c.shadowBlur=0; c.shadowOffsetX=4; c.shadowOffsetY=4; c.fillStyle='rgba(0,0,0,0.3)'; c.fillText(line,dx+4,dy+4); c.shadowOffsetX=2; c.shadowOffsetY=2; c.fillText(line,dx+2,dy+2); c.shadowBlur=0; c.shadowOffsetX=0; c.shadowOffsetY=0; }
    if (el.effects.glow||el.effects.neon) { const gs=el.effects.neon?el.glowSize*2:el.glowSize; c.shadowColor=el.glowColor; c.shadowBlur=gs; c.shadowOffsetX=0; c.shadowOffsetY=0; }
    if (el.effects['gradient-text']) { const g=c.createLinearGradient(dx-el.width/2,dy,dx+el.width/2,dy); g.addColorStop(0,el.color); g.addColorStop(1,el.textGradColor2); c.fillStyle=g; } else { c.fillStyle=el.color; }
    if (el.letterSpacing) drawTextWithSpacingCtx(c,line,dx,dy,el); else c.fillText(line,dx,dy);
    if (el.textDecoration==='underline') { const m=c.measureText(line); let ux=dx; if(el.textAlign==='center') ux=dx-m.width/2; else if(el.textAlign==='right') ux=dx-m.width; c.strokeStyle=el.color; c.lineWidth=Math.max(1,el.fontSize/20); c.beginPath(); c.moveTo(ux,dy+el.fontSize+2); c.lineTo(ux+m.width,dy+el.fontSize+2); c.stroke(); }
    if (el.strikethrough) { const m=c.measureText(line); let sx=dx; if(el.textAlign==='center') sx=dx-m.width/2; else if(el.textAlign==='right') sx=dx-m.width; c.strokeStyle=el.color; c.lineWidth=Math.max(1,el.fontSize/20); c.beginPath(); c.moveTo(sx,dy+el.fontSize*0.5); c.lineTo(sx+m.width,dy+el.fontSize*0.5); c.stroke(); }
    if (el.effects.outline||el.effects.stroke) { c.shadowBlur=0; c.shadowOffsetX=0; c.shadowOffsetY=0; c.strokeStyle=el.strokeColor; c.lineWidth=el.strokeWidth; c.lineJoin='round'; if(el.letterSpacing) drawTextStrokeWithSpacingCtx(c,line,dx,dy,el); else c.strokeText(line,dx,dy); }
    c.restore();
  });
}

function drawTextWithSpacingCtx(c,text,x,y,el) {
  const sp=el.letterSpacingValue||2; const chars=text.split(''); let cx=x;
  if(el.textAlign==='center'){const tw=chars.reduce((s,ch)=>s+c.measureText(ch).width+sp,0)-sp; cx=x-tw/2;}
  else if(el.textAlign==='right'){const tw=chars.reduce((s,ch)=>s+c.measureText(ch).width+sp,0)-sp; cx=x-tw;}
  chars.forEach(ch=>{c.fillText(ch,cx,y);cx+=c.measureText(ch).width+sp;});
}

function drawTextStrokeWithSpacingCtx(c,text,x,y,el) {
  const sp=el.letterSpacingValue||2; const chars=text.split(''); let cx=x;
  if(el.textAlign==='center'){const tw=chars.reduce((s,ch)=>s+c.measureText(ch).width+sp,0)-sp; cx=x-tw/2;}
  else if(el.textAlign==='right'){const tw=chars.reduce((s,ch)=>s+c.measureText(ch).width+sp,0)-sp; cx=x-tw;}
  chars.forEach(ch=>{c.strokeText(ch,cx,y);cx+=c.measureText(ch).width+sp;});
}

function drawImageOnCtx(c, el) {
  const cx=el.x+el.width/2, cy=el.y+el.height/2;
  c.translate(cx,cy); c.rotate(el.rotation*Math.PI/180);
  if(el.flipH) c.scale(-1,1); if(el.flipV) c.scale(1,-1);
  c.translate(-cx,-cy);
  if(el.shadow){c.shadowColor=el.shadowColor||'#000000';c.shadowBlur=el.shadowBlur||10;c.shadowOffsetX=el.shadowX||5;c.shadowOffsetY=el.shadowY||5;}
  if(el.radius>0){c.beginPath();c.roundRect(el.x,el.y,el.width,el.height,el.radius);c.clip();}
  if(el.image){c.drawImage(el.image,el.x,el.y,el.width,el.height);
    if(el.borderWidth>0){c.shadowColor='transparent';c.shadowBlur=0;c.shadowOffsetX=0;c.shadowOffsetY=0;c.strokeStyle=el.borderColor||'#ffffff';c.lineWidth=el.borderWidth;c.strokeRect(el.x,el.y,el.width,el.height);}
  }
}

function updateImageScale() {
  if (!selectedElement || selectedElement.type !== 'image') return;
  const scale = parseInt(document.getElementById('imgScale').value);
  document.getElementById('imgScaleVal').textContent = scale;
  const el = selectedElement;
  if (el.originalWidth && el.originalHeight) {
    el.width = (el.originalWidth * scale) / 100;
    el.height = (el.originalHeight * scale) / 100;
    document.getElementById('imgWidth').value = Math.round(el.width);
    document.getElementById('imgHeight').value = Math.round(el.height);
    render();
  }
}

function adjustImageSize(dim, delta) {
  if (!selectedElement || selectedElement.type !== 'image') return;
  const el = selectedElement;
  if (dim === 'width') {
    el.width = Math.max(20, el.width + delta);
    if (el.lockRatio && el.originalAspect) {
      el.height = Math.round(el.width / el.originalAspect);
    }
  } else {
    el.height = Math.max(20, el.height + delta);
    if (el.lockRatio && el.originalAspect) {
      el.width = Math.round(el.height * el.originalAspect);
    }
  }
  document.getElementById('imgWidth').value = Math.round(el.width);
  document.getElementById('imgHeight').value = Math.round(el.height);
  if (el.originalWidth) {
    const scale = Math.round((el.width / el.originalWidth) * 100);
    document.getElementById('imgScale').value = scale;
    document.getElementById('imgScaleVal').textContent = scale;
  }
  render();
}

function rotateImage(degrees) {
  if (!selectedElement || selectedElement.type !== 'image') return;
  const el = selectedElement;
  el.rotation = (el.rotation + degrees) % 360;
  document.getElementById('imgRotation').value = el.rotation;
  document.getElementById('imgRotationVal').textContent = el.rotation;
  render(); saveHistory();
}

function flipImage(direction) {
  if (!selectedElement || selectedElement.type !== 'image') return;
  const el = selectedElement;
  if (direction === 'horizontal') el.flipH = !el.flipH;
  else el.flipV = !el.flipV;
  render(); saveHistory();
  showToast(`Flipped ${direction === 'horizontal' ? 'horizontally' : 'vertically'}`);
}

function fitImageToCanvas() {
  if (!selectedElement || selectedElement.type !== 'image') return;
  const el = selectedElement;
  const maxWidth = canvasW * 0.9, maxHeight = canvasH * 0.9;
  const ratio = Math.min(maxWidth / el.originalWidth, maxHeight / el.originalHeight);
  el.width = el.originalWidth * ratio;
  el.height = el.originalHeight * ratio;
  el.x = (canvasW - el.width) / 2;
  el.y = (canvasH - el.height) / 2;
  const scale = Math.round(ratio * 100);
  document.getElementById('imgScale').value = scale;
  document.getElementById('imgScaleVal').textContent = scale;
  document.getElementById('imgWidth').value = Math.round(el.width);
  document.getElementById('imgHeight').value = Math.round(el.height);
  document.getElementById('imgX').value = Math.round(el.x);
  document.getElementById('imgY').value = Math.round(el.y);
  render(); saveHistory();
  showToast('Image fitted to canvas');
}

function resetImageTransform() {
  if (!selectedElement || selectedElement.type !== 'image') return;
  const el = selectedElement;
  el.width = el.originalWidth; el.height = el.originalHeight;
  el.rotation = 0; el.flipH = false; el.flipV = false;
  el.opacity = 1; el.radius = 0; el.borderWidth = 0; el.shadow = false;
  document.getElementById('imgScale').value = 100; document.getElementById('imgScaleVal').textContent = '100';
  document.getElementById('imgRotation').value = 0; document.getElementById('imgRotationVal').textContent = '0';
  document.getElementById('imgOpacity').value = 100; document.getElementById('imgOpacityVal').textContent = '100';
  document.getElementById('imgRadius').value = 0; document.getElementById('imgRadiusVal').textContent = '0';
  document.getElementById('imgBorderWidth').value = 0;
  document.getElementById('imgShadow').checked = false;
  document.getElementById('imgShadowControls').style.display = 'none';
  updateSelectedImage();
  showToast('Transform reset');
}

function replaceImage() {
  if (!selectedElement || selectedElement.type !== 'image') return;
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/*';
  input.onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        selectedElement.image = img;
        selectedElement.imageSrc = event.target.result;
        selectedElement.originalWidth = img.width;
        selectedElement.originalHeight = img.height;
        selectedElement.originalAspect = img.width / img.height;
        fitImageToCanvas(); render(); saveHistory();
        showToast('Image replaced');
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  };
  input.click();
}

function handleKeyboard(e) {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
  if (e.key === 'Delete' || e.key === 'Backspace') { if (selectedElement) { deleteSelected(); e.preventDefault(); } }
  if (e.key === 'Escape') { deselectAll(); closeCoverBannerModal(); if (cropMode) cancelCrop(); if (currentTool === 'draw') setTool('select'); }
  if (e.ctrlKey || e.metaKey) {
    if (e.key === 'z') { e.preventDefault(); undoAction(); }
    if (e.key === 'y') { e.preventDefault(); redoAction(); }
    if (e.key === 'd') { e.preventDefault(); duplicateSelected(); }
    if (e.key === 's') { e.preventDefault(); exportHD(); }
  }
  if (selectedElement && ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)) {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    if (e.key === 'ArrowUp') moveText(0, -step);
    if (e.key === 'ArrowDown') moveText(0, step);
    if (e.key === 'ArrowLeft') moveText(-step, 0);
    if (e.key === 'ArrowRight') moveText(step, 0);
  }
}

function clearCanvas() {
  if (elements.length === 0) return;
  if (confirm('Clear all elements? This cannot be undone.')) {
    elements = []; selectedElement = null; saveHistory(); render(); updateLayersList();
    showToast('Canvas cleared');
  }
}

function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = 'toast show success';
  setTimeout(() => { toast.className = 'toast'; }, 3000);
}

function togglePanel(section) {
  if (typeof section === 'string') section = document.getElementById(section);
  section.classList.toggle('collapsed');
}

function updateOutputSize() {
  const scale = parseInt(document.getElementById('exportScale').value);
  document.getElementById('outputSize').textContent = `${canvasW*scale} × ${canvasH*scale}`;
}

window.addEventListener('resize', () => { fitCanvasToView(); });

document.getElementById('coverBannerModal')?.addEventListener('click', function(e) {
  if (e.target === this) closeCoverBannerModal();
});

window.addEventListener('load', () => {
  setTimeout(() => {
    fitCanvasToView(); saveHistory(); updateLayersList();
    showToast('🎨 Welcome! Click "T" for text, "🖼️" for image, "✏️" to draw, or use crop controls!');
  }, 100);
});