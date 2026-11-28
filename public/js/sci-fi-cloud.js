/**
 * Sci-Fi Quantum Holographic Message Cloud Engine for AnonConnect
 * Optimizations:
 * - High-efficiency thermal architecture: 0% idle CPU/GPU (smart dirty-flag rendering loop)
 * - Removed heavy software canvas shadowBlur rasterization
 * - Static background canvas drawing (zero continuous 120 FPS clearing/particles loop)
 * - Chrono Flow touch & wheel scrolling with momentum & culling
 * - Capped Device Pixel Ratio (DPR <= 1.75) for modern high-refresh OLED devices
 */

const NEON_PALETTES = [
  { name: 'Cyan', main: '#00f3ff', glow: 'rgba(0, 243, 255, 0.5)' },
  { name: 'Magenta', main: '#ff007f', glow: 'rgba(255, 0, 127, 0.5)' },
  { name: 'Lime', main: '#00ff9d', glow: 'rgba(0, 255, 157, 0.5)' },
  { name: 'Amber', main: '#ffb700', glow: 'rgba(255, 183, 0, 0.5)' },
  { name: 'Violet', main: '#a064ff', glow: 'rgba(160, 100, 255, 0.5)' },
  { name: 'Aqua', main: '#00d2ff', glow: 'rgba(0, 210, 255, 0.5)' },
  { name: 'Coral', main: '#ff5e62', glow: 'rgba(255, 94, 98, 0.5)' },
  { name: 'Emerald', main: '#00e676', glow: 'rgba(0, 230, 118, 0.5)' }
];

export function getUserColor(username) {
  if (!username || username === 'SYSTEM') return { main: '#8fa0c9', glow: 'rgba(143, 160, 201, 0.3)' };
  let hash = 0;
  for (let i = 0; i < username.length; i++) {
    hash = username.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % NEON_PALETTES.length;
  return NEON_PALETTES[index];
}

export function formatRelativeTime(timestamp) {
  if (!timestamp) return '';
  const now = Date.now();
  const created = new Date(timestamp).getTime();
  const ageMs = Math.max(0, now - created);
  
  if (ageMs < 10000) return 'Just now';
  if (ageMs < 60000) return `${Math.floor(ageMs / 1000)}s ago`;
  if (ageMs < 3600000) return `${Math.floor(ageMs / 60000)}m ago`;
  return `${Math.floor(ageMs / 3600000)}h ago`;
}

export function fitText(ctx, text, maxWidth) {
  if (!text || maxWidth <= 0) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;

  const ellipsis = '…';
  const ellipsisWidth = ctx.measureText(ellipsis).width;
  if (ellipsisWidth >= maxWidth) return '';

  let low = 0;
  let high = text.length;
  let best = '';

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const sub = text.slice(0, mid);
    const w = ctx.measureText(sub).width + ellipsisWidth;
    if (w <= maxWidth) {
      best = sub;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return best ? best + ellipsis : '';
}

export class SciFiCloudEngine {
  constructor(canvasId, bgCanvasId) {
    this.canvas = document.getElementById(canvasId);
    this.bgCanvas = document.getElementById(bgCanvasId);
    this.emptyNotice = document.getElementById('emptyCloudNotice');

    // Inspect Popover DOM
    this.inspectCard = document.getElementById('hudInspectCard');
    this.inspectAuthor = document.getElementById('inspectAuthor');
    this.inspectTime = document.getElementById('inspectTime');
    this.inspectText = document.getElementById('inspectText');
    this.inspectImageWrap = document.getElementById('inspectImageWrap');
    this.inspectImageContainer = document.getElementById('inspectImageContainer');
    this.inspectImage = document.getElementById('inspectImage');
    this.inspectReactions = document.getElementById('inspectReactions');
    this.closeInspectBtn = document.getElementById('closeInspectBtn');

    this.messages = [];
    this.nodeStates = new Map(); // id -> { x, y, targetX, targetY, scale, alpha, pulse, width, height, baseX, baseY }
    this.viewMode = 'chrono'; // 'orbit', 'chrono', 'heatmap'
    this.messageTTL = 0;
    this.mySocketId = '';
    this.hoveredNodeId = null;
    this.animationFrameId = null;

    // Scrolling & Thermal Animation State
    this.chronoScrollY = 0;
    this.maxScrollY = 0;
    this.isScrolling = false;
    this.isAnimating = false;
    this.touchMoved = false;
    this.imageCache = new Map();

    this.initBgCanvas();
    this.initCloudCanvas();
    this.initInspectCard();
    this.startExpirationTicker();
  }

  getCachedImage(url) {
    if (!url) return null;
    let img = this.imageCache.get(url);
    if (!img) {
      img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.requestRender();
      };
      img.onerror = () => {
        if (img.crossOrigin) {
          img.crossOrigin = null;
          img.src = url;
        }
      };
      img.src = url;
      this.imageCache.set(url, img);
    }
    return img;
  }

  initBgCanvas() {
    if (!this.bgCanvas) return;
    this.bgCtx = this.bgCanvas.getContext('2d');
    this.resizeCanvases();
  }

  drawStaticBackground() {
    if (!this.bgCtx || !this.bgCanvas) return;
    const ctx = this.bgCtx;
    const w = this.canvasWidth || window.innerWidth;
    const h = this.canvasHeight || window.innerHeight;

    ctx.clearRect(0, 0, w, h);

    // Subtle static cybernetic grid lines
    ctx.strokeStyle = 'rgba(0, 243, 255, 0.025)';
    ctx.lineWidth = 1;
    const gridSize = 64;
    for (let x = 0; x < w; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Static ambient stars (drawn once, no 120 FPS continuous computation)
    const starColors = ['rgba(0, 243, 255, 0.4)', 'rgba(255, 0, 127, 0.3)', 'rgba(0, 255, 157, 0.35)'];
    for (let i = 0; i < 35; i++) {
      const sx = (((i * 137.5) % 1000) / 1000) * w;
      const sy = (((i * 269.3) % 1000) / 1000) * h;
      const color = starColors[i % starColors.length];
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sx, sy, i % 3 === 0 ? 1.8 : 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  initCloudCanvas() {
    if (!this.canvas) return;
    this.ctx = this.canvas.getContext('2d');

    this.resizeCanvases();
    window.addEventListener('resize', () => {
      this.resizeCanvases();
      this.recalculateTargets();
      this.requestRender();
    });

    // Mouse hover & click events
    this.canvas.addEventListener('mousemove', (e) => {
      this.handleMouseMove(e);
      this.requestRender();
    });
    this.canvas.addEventListener('mouseleave', () => {
      this.hoveredNodeId = null;
      this.canvas.style.cursor = 'default';
      this.requestRender();
    });
    this.canvas.addEventListener('click', (e) => {
      if (!this.touchMoved) {
        this.handleClick(e);
      }
    });

    // Wheel event for Chrono Flow scrolling
    this.canvas.addEventListener('wheel', (e) => {
      if (this.viewMode === 'chrono' && this.maxScrollY > 0) {
        e.preventDefault();
        this.chronoScrollY = Math.max(0, Math.min(this.maxScrollY, this.chronoScrollY + e.deltaY));
        this.updateScrollTargets();
        this.requestRender();
      }
    }, { passive: false });

    // Touch events for mobile scrolling on Chrono Flow
    let touchStartY = 0;
    let initialScrollY = 0;
    let lastTouchY = 0;
    let touchVelocity = 0;
    let lastTouchTime = 0;

    this.canvas.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) {
        this.touchMoved = false;
        touchStartY = e.touches[0].clientY;
        lastTouchY = touchStartY;
        initialScrollY = this.chronoScrollY;
        lastTouchTime = Date.now();
        touchVelocity = 0;
        this.isScrolling = true;
      }
    }, { passive: true });

    this.canvas.addEventListener('touchmove', (e) => {
      if (this.viewMode !== 'chrono' || e.touches.length !== 1) return;
      const currentY = e.touches[0].clientY;
      const deltaY = touchStartY - currentY;

      if (Math.abs(deltaY) > 6) {
        this.touchMoved = true;
      }

      const now = Date.now();
      const dt = Math.max(1, now - lastTouchTime);
      touchVelocity = (lastTouchY - currentY) / dt;
      lastTouchY = currentY;
      lastTouchTime = now;

      this.chronoScrollY = Math.max(0, Math.min(this.maxScrollY, initialScrollY + deltaY));
      this.updateScrollTargets();
      this.requestRender();
    }, { passive: true });

    this.canvas.addEventListener('touchend', () => {
      this.isScrolling = false;
      if (this.viewMode === 'chrono' && Math.abs(touchVelocity) > 0.25) {
        this.applyMomentum(touchVelocity);
      } else {
        this.requestRender();
      }
    }, { passive: true });

    // Initial render
    this.requestRender();
  }

  applyMomentum(velocity) {
    let vel = velocity * 14;
    const step = () => {
      if (Math.abs(vel) < 0.4 || this.isScrolling) {
        this.requestRender();
        return;
      }
      this.chronoScrollY = Math.max(0, Math.min(this.maxScrollY, this.chronoScrollY + vel));
      vel *= 0.91;
      this.updateScrollTargets();
      this.requestRender();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  resizeCanvases() {
    // Cap DPR to 1.75 max to eliminate massive fill-rate burn on S24 Ultra & 120Hz displays
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const rect = this.canvas && this.canvas.parentElement
      ? this.canvas.parentElement.getBoundingClientRect()
      : { width: window.innerWidth, height: window.innerHeight };

    this.canvasWidth = rect.width;
    this.canvasHeight = rect.height;

    if (this.bgCanvas) {
      this.bgCanvas.width = window.innerWidth * dpr;
      this.bgCanvas.height = window.innerHeight * dpr;
      if (this.bgCtx) {
        this.bgCtx.scale(dpr, dpr);
        this.drawStaticBackground();
      }
    }

    if (this.canvas) {
      this.canvas.width = rect.width * dpr;
      this.canvas.height = rect.height * dpr;
      if (this.ctx) {
        this.ctx.scale(dpr, dpr);
      }
    }
  }

  initInspectCard() {
    if (this.closeInspectBtn) {
      this.closeInspectBtn.addEventListener('click', () => {
        this.inspectCard.classList.add('hidden');
        if (this.inspectImage) {
          this.inspectImage.src = '';
          this.inspectImage.classList.remove('loading-full');
        }
      });
    }

    document.querySelectorAll('.inspect-react-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const messageId = this.inspectCard.dataset.messageId;
        const emoji = btn.dataset.emoji;
        if (messageId && emoji && this.onReactionClick) {
          this.onReactionClick(messageId, emoji);
        }
      });
    });
  }

  setViewMode(mode) {
    if (['orbit', 'chrono', 'heatmap'].includes(mode)) {
      this.viewMode = mode;
      if (mode === 'chrono') {
        this.chronoScrollY = 0;
      }
      this.recalculateTargets();
      this.requestRender();
    }
  }

  clear() {
    this.messages = [];
    this.nodeStates.clear();
    this.chronoScrollY = 0;
    this.maxScrollY = 0;
    if (this.inspectCard) {
      this.inspectCard.classList.add('hidden');
    }
    if (this.inspectImage) {
      this.inspectImage.src = '';
      this.inspectImage.classList.remove('loading-full');
    }
    if (this.emptyNotice) this.emptyNotice.style.display = 'flex';
    this.requestRender();
  }

  setMessages(messagesList, messageTTL = 0, mySocketId = '') {
    // Retain any recent optimistic local messages (e.g. taken with camera right before reconnect)
    const recentLocal = this.messages.filter((m) =>
      (m.id?.startsWith('img-') || m.id?.startsWith('gif-')) &&
      (Date.now() - new Date(m.timestamp).getTime() < 25000)
    );

    this.clear();
    this.messageTTL = messageTTL;
    this.mySocketId = mySocketId;

    const combined = [...messagesList.filter((m) => m.type !== 'system')];
    recentLocal.forEach((local) => {
      const exists = combined.some((c) => c.id === local.id || (local.imageId && c.imageId === local.imageId));
      if (!exists) {
        combined.push(local);
      }
    });

    // Sort chronologically ascending (oldest first, newest last)
    this.messages = combined.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

    this.messages.forEach((msg) => this.initNodeState(msg));
    this.recalculateTargets();
    this.requestRender();
  }

  addMessage(data) {
    if (data.type === 'system') return;
    if (this.messages.some((m) => m.id === data.id)) return;

    // Check if matching optimistic message by imageId or clientMessageId exists
    const matchId = data.imageId || data.clientMessageId;
    if (matchId) {
      const existing = this.messages.find((m) => m.id === matchId || m.imageId === matchId || m.clientMessageId === matchId);
      if (existing) {
        existing.id = data.id || existing.id;
        if (data.imageUrl) existing.imageUrl = data.imageUrl;
        if (data.thumbUrl) existing.thumbUrl = data.thumbUrl;
        if (data.downloadUrl) existing.downloadUrl = data.downloadUrl;
        this.requestRender();
        return;
      }
    }

    // Deduplicate matching recent GIF by identical imageUrl from same sender within 15 seconds
    if (data.isGif && data.imageUrl) {
      const recentGifMatch = this.messages.find((m) =>
        m.isGif &&
        m.imageUrl === data.imageUrl &&
        m.username === data.username &&
        Math.abs(new Date(data.timestamp).getTime() - new Date(m.timestamp).getTime()) < 15000
      );
      if (recentGifMatch) {
        recentGifMatch.id = data.id;
        this.requestRender();
        return;
      }
    }

    this.messages.push(data);
    this.initNodeState(data, true); // brand new message triggers pulse effect
    this.recalculateTargets();
    this.requestRender();
  }

  removeMessage(messageId) {
    this.messages = this.messages.filter((m) => m.id !== messageId);
    this.nodeStates.delete(messageId);
    this.recalculateTargets();
    this.requestRender();
  }

  updateReactions(messageId, reactions = []) {
    const msg = this.messages.find((m) => m.id === messageId);
    if (!msg) return;

    msg.reactions = reactions;
    const state = this.nodeStates.get(messageId);
    if (state) state.pulse = 1.0;
    this.recalculateTargets();
    this.requestRender();

    if (this.inspectCard && this.inspectCard.dataset.messageId === messageId) {
      this.renderInspectReactions(reactions);
    }
  }

  initNodeState(msg, isNew = false) {
    const centerX = (this.canvasWidth || window.innerWidth) / 2;
    const centerY = (this.canvasHeight || window.innerHeight) / 2;

    this.nodeStates.set(msg.id, {
      x: centerX + (Math.random() - 0.5) * 60,
      y: centerY + (Math.random() - 0.5) * 60,
      targetX: centerX,
      targetY: centerY,
      baseX: centerX,
      baseY: centerY,
      scale: isNew ? 2.2 : 1.0,
      alpha: 1.0,
      pulse: isNew ? 1.0 : 0,
      width: 160,
      height: 60
    });
  }

  recalculateTargets() {
    if (this.messages.length === 0) {
      if (this.emptyNotice) this.emptyNotice.style.display = 'flex';
      return;
    }
    if (this.emptyNotice) this.emptyNotice.style.display = 'none';

    const w = this.canvasWidth || window.innerWidth;
    const h = this.canvasHeight || window.innerHeight;
    const centerX = w / 2;
    const centerY = h / 2;
    const total = this.messages.length;

    // Latest message index is total - 1
    const latestId = this.messages[total - 1]?.id;
    const isMobile = w < 650;

    if (this.viewMode === 'orbit') {
      // Quantum Orbit: Latest message is in focal center-top spot, older ones orbit around
      this.messages.forEach((msg, idx) => {
        const state = this.nodeStates.get(msg.id);
        if (!state) return;

        const isLatest = msg.id === latestId;
        const indexFromLatest = total - 1 - idx; // 0 for newest, 1 for 2nd newest, etc.

        if (isLatest) {
          state.targetX = centerX;
          state.targetY = isMobile ? 80 : Math.max(90, centerY - h * 0.22);
        } else {
          const angle = indexFromLatest * 0.95 + 0.4;
          const radius = (isMobile ? 65 : 110) + indexFromLatest * (isMobile ? 35 : 55);
          const maxRadiusX = isMobile ? w * 0.28 : w * 0.42;
          const maxRadiusY = isMobile ? h * 0.28 : h * 0.38;

          const rx = Math.min(radius, maxRadiusX);
          const ry = Math.min(radius * 0.7, maxRadiusY);

          state.targetX = centerX + Math.cos(angle) * rx;
          state.targetY = centerY + Math.sin(angle) * ry + (isMobile ? 20 : 30);
        }
      });
    } else if (this.viewMode === 'chrono') {
      const startY = isMobile ? 65 : 80;
      const colOffset = isMobile ? Math.min(95, w * 0.24) : Math.min(220, w * 0.25);

      const latestMsg = this.messages[total - 1];
      const isLatestMedia = latestMsg && (latestMsg.type === 'image' || latestMsg.isGif) && Boolean(latestMsg.imageUrl || latestMsg.imageData || latestMsg.thumbUrl || latestMsg.thumbData || latestMsg.downloadUrl);
      const topGap = isLatestMedia ? (isMobile ? 125 : 155) : (isMobile ? 65 : 75);
      const colY = [startY + topGap, startY + topGap];

      // Distribute from newest (total - 1) down to oldest (0)
      for (let i = total - 1; i >= 0; i--) {
        const msg = this.messages[i];
        const state = this.nodeStates.get(msg.id);
        if (!state) continue;

        const indexFromLatest = total - 1 - i;
        if (indexFromLatest === 0) {
          state.baseX = centerX;
          state.baseY = startY;
        } else {
          const col = colY[0] <= colY[1] ? 0 : 1;
          const offsetX = (col === 0 ? -1 : 1) * colOffset;
          state.baseX = centerX + offsetX;
          state.baseY = colY[col];
          const isMedia = (msg.type === 'image' || msg.isGif) && Boolean(msg.imageUrl || msg.imageData || msg.thumbUrl || msg.thumbData || msg.downloadUrl);
          const approxH = isMedia ? (isMobile ? 125 : 150) : (isMobile ? 58 : 68);
          colY[col] += approxH + (isMobile ? 12 : 16);
        }

        state.targetX = state.baseX;
        state.targetY = state.baseY - this.chronoScrollY;
      }

      const contentBottom = Math.max(colY[0], colY[1]) + 90;
      this.maxScrollY = Math.max(0, contentBottom - h + 80);
      this.chronoScrollY = Math.max(0, Math.min(this.maxScrollY, this.chronoScrollY));
    } else if (this.viewMode === 'heatmap') {
      // Heatmap Mode: Sorted by reaction count + recency score
      const scored = [...this.messages].map(msg => {
        const reactionCount = (msg.reactions || []).reduce((sum, r) => sum + (r.count || 0), 0);
        const ageMs = Date.now() - new Date(msg.timestamp).getTime();
        const score = reactionCount * 3 + Math.max(0, 10 - ageMs / 30000);
        return { msg, score };
      }).sort((a, b) => b.score - a.score);

      scored.forEach((item, rank) => {
        const state = this.nodeStates.get(item.msg.id);
        if (!state) return;

        const angle = rank * 1.2;
        const radius = (isMobile ? 50 : 70) + rank * (isMobile ? 35 : 60);
        state.targetX = centerX + Math.cos(angle) * Math.min(radius, w * (isMobile ? 0.28 : 0.4));
        state.targetY = centerY + Math.sin(angle) * Math.min(radius * 0.65, h * (isMobile ? 0.28 : 0.35));
      });
    }
  }

  updateScrollTargets() {
    if (this.viewMode !== 'chrono') return;
    this.messages.forEach((msg) => {
      const state = this.nodeStates.get(msg.id);
      if (state && state.baseY !== undefined) {
        state.targetY = state.baseY - this.chronoScrollY;
      }
    });
  }

  handleMouseMove(e) {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    let foundHover = null;
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const msg = this.messages[i];
      const state = this.nodeStates.get(msg.id);
      if (!state) continue;

      const halfW = state.width / 2;
      const halfH = state.height / 2;
      const cx = state.renderX !== undefined ? state.renderX : state.x;
      const cy = state.renderY !== undefined ? state.renderY : state.y;

      if (mx >= cx - halfW && mx <= cx + halfW && my >= cy - halfH && my <= cy + halfH) {
        foundHover = msg.id;
        break;
      }
    }

    if (this.hoveredNodeId !== foundHover) {
      this.hoveredNodeId = foundHover;
      this.canvas.style.cursor = foundHover ? 'pointer' : 'default';
      this.requestRender();
    }
  }

  handleClick(e) {
    if (this.touchMoved) return;
    const rect = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    let targetId = this.hoveredNodeId;
    if (!targetId) {
      for (let i = this.messages.length - 1; i >= 0; i--) {
        const msg = this.messages[i];
        const state = this.nodeStates.get(msg.id);
        if (!state) continue;
        const halfW = state.width / 2;
        const halfH = state.height / 2;
        const cx = state.renderX !== undefined ? state.renderX : state.x;
        const cy = state.renderY !== undefined ? state.renderY : state.y;
        if (mx >= cx - halfW && mx <= cx + halfW && my >= cy - halfH && my <= cy + halfH) {
          targetId = msg.id;
          break;
        }
      }
    }

    if (targetId) {
      const msg = this.messages.find((m) => m.id === targetId);
      if (msg) this.showInspectCard(msg);
    }
  }

  calculateScale(msg, isLatest) {
    const now = Date.now();
    const created = new Date(msg.timestamp).getTime();
    const ageSeconds = Math.max(0, (now - created) / 1000);
    const screenWidth = this.canvasWidth || window.innerWidth;
    const isMobile = screenWidth < 650;
    
    // In Chrono flow, keep card scales unified (1.0 - 1.15) for balanced column alignment
    if (this.viewMode === 'chrono') {
      return isLatest ? 1.15 : 1.0;
    }

    // Dynamic Recency Curve for Orbit / Heatmap
    let recencyScale = 1.0;
    if (ageSeconds < 15) recencyScale = isMobile ? 1.2 : 1.45;
    else if (ageSeconds < 45) recencyScale = isMobile ? 1.1 : 1.3;
    else if (ageSeconds < 120) recencyScale = isMobile ? 1.0 : 1.15;
    else if (ageSeconds < 300) recencyScale = isMobile ? 0.95 : 1.05;
    else recencyScale = isMobile ? 0.85 : 0.9;

    const reactionCount = (msg.reactions || []).reduce((sum, r) => sum + (r.count || 0), 0);
    const reactionBonus = Math.min(0.25, reactionCount * 0.08);

    const baseCalculated = recencyScale + reactionBonus;
    return isLatest 
      ? Math.max(isMobile ? 1.2 : 1.45, baseCalculated) 
      : Math.max(isMobile ? 0.8 : 0.85, baseCalculated);
  }

  animateCloud() {
    if (!this.ctx) return;

    const ctx = this.ctx;
    const w = this.canvasWidth || window.innerWidth;
    const h = this.canvasHeight || window.innerHeight;

    ctx.clearRect(0, 0, w, h);

    const latestId = this.messages[this.messages.length - 1]?.id;

    // Render connecting orbit lines in Quantum Orbit mode
    if (this.viewMode === 'orbit' && this.messages.length > 1) {
      const latestState = this.nodeStates.get(latestId);
      if (latestState) {
        ctx.save();
        ctx.strokeStyle = 'rgba(0, 243, 255, 0.08)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 6]);
        this.messages.forEach((msg) => {
          if (msg.id === latestId) return;
          const s = this.nodeStates.get(msg.id);
          if (s) {
            ctx.beginPath();
            ctx.moveTo(latestState.x, latestState.y);
            ctx.lineTo(s.x, s.y);
            ctx.stroke();
          }
        });
        ctx.restore();
      }
    }

    let hasMotion = false;

    // Render nodes
    this.messages.forEach((msg, idx) => {
      const state = this.nodeStates.get(msg.id);
      if (!state) return;

      const isLatest = msg.id === latestId;
      const isHovered = msg.id === this.hoveredNodeId;
      const palette = getUserColor(msg.username);

      // Lerp positioning
      const dx = state.targetX - state.x;
      const dy = state.targetY - state.y;
      state.x += dx * 0.18;
      state.y += dy * 0.18;

      // Target scale & Lerp scale
      const targetScale = this.calculateScale(msg, isLatest) * (isHovered ? 1.15 : 1.0);
      const ds = targetScale - state.scale;
      state.scale += ds * 0.18;

      // Decay pulse
      if (state.pulse > 0) state.pulse *= 0.88;

      // Motion threshold check
      if (Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25 || Math.abs(ds) > 0.015 || state.pulse > 0.02) {
        hasMotion = true;
      }

      // Viewport culling in Chrono mode (skip off-screen nodes for instant speed)
      if (this.viewMode === 'chrono') {
        const halfH = (state.height || 60) / 2;
        if (state.y + halfH < -40 || state.y - halfH > h + 40) {
          return;
        }
      }

      // Render Holographic Node Box (pure hardware-accelerated geometry, zero shadowBlur)
      this.renderNode(ctx, msg, state.x, state.y, state.scale, palette, isLatest, isHovered, idx, state);
    });

    // Render scrollbar indicator in Chrono mode
    if (this.viewMode === 'chrono' && this.maxScrollY > 10) {
      const trackH = Math.max(50, h - 160);
      const trackY = 80;
      const thumbH = Math.max(24, Math.min(trackH, (h / (h + this.maxScrollY)) * trackH));
      const scrollRatio = this.chronoScrollY / this.maxScrollY;
      const thumbY = trackY + scrollRatio * (trackH - thumbH);

      ctx.save();
      ctx.fillStyle = 'rgba(0, 243, 255, 0.35)';
      ctx.beginPath();
      ctx.roundRect(w - 6, thumbY, 3, thumbH, 2);
      ctx.fill();
      ctx.restore();
    }

    // Smart render loop: only continue if motion is pending or actively scrolling
    if (hasMotion || this.isScrolling) {
      this.animationFrameId = requestAnimationFrame(() => this.animateCloud());
    } else {
      this.isAnimating = false;
    }
  }

  requestRender() {
    if (!this.isAnimating) {
      this.isAnimating = true;
      this.animationFrameId = requestAnimationFrame(() => this.animateCloud());
    }
  }

  renderNode(ctx, msg, x, y, scale, palette, isLatest, isHovered, idx, state) {
    ctx.save();

    const isMobile = (this.canvasWidth || window.innerWidth) < 650;
    const canvasW = this.canvasWidth || window.innerWidth;

    // Node Typography & Content sizing
    const baseFontSize = isMobile
      ? Math.min(13, Math.max(11, Math.round(11.5 * (isLatest ? 1.12 : 1))))
      : Math.min(15, Math.max(12, Math.round(13 * (isLatest ? 1.15 : 1))));

    const authorFontSize = Math.max(10, Math.min(12, Math.floor(11 * (scale > 1.4 ? 1.1 : 1))));
    const timeFontSize = Math.max(9, Math.min(11, Math.floor(9.5 * (scale > 1.4 ? 1.05 : 1))));
    const badgeFontSize = Math.max(9, Math.min(11, Math.floor(9.5 * (scale > 1.4 ? 1.05 : 1))));

    const rawText = msg.isBlocked
      ? (msg.text || '[Notice: Message blocked]')
      : (msg.text
        ? (msg.type === 'image' ? `📷 ${msg.text}` : (msg.isGif ? `🎬 ${msg.text}` : msg.text))
        : (msg.isGif ? '🎬 GIF' : (msg.type === 'image' ? '📷 Photo' : '')));
    const relTime = formatRelativeTime(msg.timestamp);
    const authorStr = msg.username || 'Anon';

    // Reactions string and width
    let rxStr = '';
    let rxWidth = 0;
    const rxFontSize = Math.max(9, Math.min(11, Math.floor(10 * scale)));
    if (msg.reactions && msg.reactions.length > 0) {
      rxStr = msg.reactions.map(r => `${r.emoji}${r.count}`).join(' ');
      ctx.font = `600 ${rxFontSize}px sans-serif`;
      rxWidth = ctx.measureText(rxStr).width;
    }

    // Measure Header components
    ctx.font = `500 ${timeFontSize}px 'Inter', sans-serif`;
    const timeWidth = ctx.measureText(relTime).width;

    ctx.font = `800 ${badgeFontSize}px 'Space Grotesk', sans-serif`;
    const badgeWidth = isLatest ? ctx.measureText('⚡ LATEST').width + 8 : 0;

    ctx.font = `700 ${authorFontSize}px 'Rajdhani', sans-serif`;
    const authorRawWidth = ctx.measureText(authorStr.toUpperCase()).width;

    // Determine max allowed card width based on view mode and device
    const isChronoMobile = this.viewMode === 'chrono' && isMobile;
    const isChrono = this.viewMode === 'chrono';
    const paddingX = Math.floor(isChronoMobile ? 8 : (isMobile ? 12 : 15));

    let maxAllowedWidth;
    let minNodeW;
    if (isChronoMobile) {
      maxAllowedWidth = Math.min(canvasW * 0.46, 175);
      minNodeW = Math.min(120, canvasW * 0.40);
    } else if (isChrono) {
      maxAllowedWidth = Math.min(canvasW * 0.42, 300);
      minNodeW = 160;
    } else if (isMobile) {
      maxAllowedWidth = Math.min(canvasW - 24, 270);
      minNodeW = 140;
    } else {
      maxAllowedWidth = Math.min(canvasW * 0.45, 350);
      minNodeW = 170;
    }

    const isMedia = !msg.isBlocked && (msg.type === 'image' || Boolean(msg.isGif)) && Boolean(msg.imageUrl || msg.imageData || msg.thumbUrl || msg.thumbData || msg.downloadUrl);
    const hasCaption = Boolean(msg.text && msg.text.trim());

    // Measure unconstrained text width to give the card an optimal natural width
    ctx.font = `600 ${baseFontSize}px 'Space Grotesk', sans-serif`;
    const unconstrainedTextW = ctx.measureText(rawText).width + (rxWidth > 0 ? rxWidth + 10 : 0);
    const unconstrainedHeaderW = authorRawWidth + badgeWidth + timeWidth + 12;

    const desiredContentW = Math.max(unconstrainedTextW, unconstrainedHeaderW);
    let calculatedNodeW = Math.max(minNodeW, desiredContentW + paddingX * 2);
    if (isMedia) {
      calculatedNodeW = Math.max(isMobile ? 150 : 210, calculatedNodeW);
    }
    const nodeWidth = Math.min(calculatedNodeW, maxAllowedWidth);

    // Node Height: calculated precisely so header, divider, media preview window, and body text fit
    const headerH = Math.floor(20 * (scale > 1.4 ? 1.1 : 1));
    const dividerGap = 6;
    const previewW = nodeWidth - paddingX * 2;
    const previewH = isMedia ? Math.round(isMobile ? Math.min(78, previewW * 0.56) : Math.min(105, previewW * 0.52)) : 0;
    const bodyGap = Math.floor(18 + (baseFontSize - 11) * 0.6);
    const bottomPadding = Math.max(8, Math.floor(baseFontSize * 0.65));
    const captionGap = hasCaption ? bodyGap + 4 : 0;
    const rxOnlyGap = (!hasCaption && rxWidth > 0) ? 16 : 0;
    const nodeHeight = isMedia
      ? headerH + dividerGap + previewH + captionGap + rxOnlyGap + bottomPadding + 2
      : headerH + dividerGap + bodyGap + bottomPadding;

    state.width = nodeWidth;
    state.height = nodeHeight;

    const halfW = nodeWidth / 2;
    const halfH = nodeHeight / 2;

    // Clamp rectX strictly within screen bounds
    let rectX = x - halfW;
    const edgeMargin = isChronoMobile ? 4 : 12;
    rectX = Math.max(edgeMargin, Math.min(canvasW - nodeWidth - edgeMargin, rectX));
    const rectY = y - halfH;
    const radius = Math.min(10, Math.floor(7 * (scale > 1.4 ? 1.15 : 1)));

    state.renderX = rectX + halfW;
    state.renderY = rectY + halfH;

    // 1. Draw Card Background
    ctx.fillStyle = msg.isBlocked
      ? 'rgba(32, 10, 16, 0.94)'
      : (isLatest ? 'rgba(8, 20, 36, 0.94)' : 'rgba(12, 16, 26, 0.88)');
    ctx.beginPath();
    ctx.roundRect(rectX, rectY, nodeWidth, nodeHeight, radius);
    ctx.fill();

    // 2. Crisp Card Stroke
    ctx.lineWidth = msg.isBlocked ? 1.5 : (isLatest ? 2 : isHovered ? 1.5 : 1);
    ctx.strokeStyle = msg.isBlocked
      ? '#ff4d6d'
      : (isLatest ? '#00f3ff' : isHovered ? palette.main : 'rgba(0, 243, 255, 0.25)');
    ctx.stroke();

    if (isLatest && !msg.isBlocked) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0, 243, 255, 0.35)';
      ctx.strokeRect(rectX - 2, rectY - 2, nodeWidth + 4, nodeHeight + 4);
    }

    // 3. Corner Sci-Fi Tech Accents
    ctx.fillStyle = msg.isBlocked ? '#ff4d6d' : palette.main;
    ctx.fillRect(rectX, rectY, 4, 4);
    ctx.fillRect(rectX + nodeWidth - 4, rectY, 4, 4);
    ctx.fillRect(rectX, rectY + nodeHeight - 4, 4, 4);
    ctx.fillRect(rectX + nodeWidth - 4, rectY + nodeHeight - 4, 4, 4);

    // 4. Safe Clip Inner Content Boundary (zero content can ever leak outside the card)
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(rectX + 1, rectY + 1, nodeWidth - 2, nodeHeight - 2, Math.max(0, radius - 1));
    ctx.clip();

    // 5. Header Row
    const headerY = rectY + headerH - 2;

    // Available width for author name
    const availAuthorW = Math.max(20, nodeWidth - paddingX * 2 - timeWidth - badgeWidth - 8);
    ctx.font = `700 ${authorFontSize}px 'Rajdhani', sans-serif`;
    const displayAuthor = fitText(ctx, authorStr.toUpperCase(), availAuthorW);
    ctx.fillStyle = palette.main;
    ctx.fillText(displayAuthor, rectX + paddingX, headerY);

    const authorActualW = ctx.measureText(displayAuthor).width;

    // Recency Badge Tag (e.g. ⚡ LATEST)
    if (isLatest) {
      const badgeX = rectX + paddingX + authorActualW + 6;
      ctx.fillStyle = '#00f3ff';
      ctx.font = `800 ${badgeFontSize}px 'Space Grotesk', sans-serif`;
      ctx.fillText('⚡ LATEST', badgeX, headerY);
    }

    // Timestamp Tag
    ctx.fillStyle = 'rgba(160, 180, 210, 0.75)';
    ctx.font = `500 ${timeFontSize}px 'Inter', sans-serif`;
    ctx.fillText(relTime, rectX + nodeWidth - paddingX - timeWidth, headerY);

    // Subtle Divider Line
    const dividerY = rectY + headerH + Math.floor(dividerGap / 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rectX + paddingX, dividerY);
    ctx.lineTo(rectX + nodeWidth - paddingX, dividerY);
    ctx.stroke();

    if (isMedia) {
      // 6. Media Small Preview Window (not full size, compact HUD frame)
      const previewX = rectX + paddingX;
      const previewY = dividerY + 5;

      // Small preview container background
      ctx.fillStyle = 'rgba(0, 6, 18, 0.85)';
      ctx.beginPath();
      ctx.roundRect(previewX, previewY, previewW, previewH, 5);
      ctx.fill();

      // Render image/GIF thumbnail with center-crop
      const mediaUrl = msg.thumbUrl || msg.thumbData || msg.imageUrl || msg.imageData || msg.downloadUrl;
      const img = mediaUrl ? this.getCachedImage(mediaUrl) : null;
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(previewX, previewY, previewW, previewH, 5);
        ctx.clip();

        const imgAspect = img.naturalWidth / img.naturalHeight;
        const boxAspect = previewW / previewH;
        let sW, sH, sX, sY;
        if (imgAspect > boxAspect) {
          sH = img.naturalHeight;
          sW = sH * boxAspect;
          sX = (img.naturalWidth - sW) / 2;
          sY = 0;
        } else {
          sW = img.naturalWidth;
          sH = sW / boxAspect;
          sX = 0;
          sY = (img.naturalHeight - sH) / 2;
        }
        ctx.drawImage(img, sX, sY, sW, sH, previewX, previewY, previewW, previewH);
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(0, 240, 255, 0.06)';
        ctx.fillRect(previewX, previewY, previewW, previewH);
        ctx.fillStyle = 'rgba(0, 240, 255, 0.7)';
        ctx.font = `600 ${isMobile ? 10 : 11}px 'Space Grotesk', sans-serif`;
        ctx.fillText(msg.isGif ? '🎬 GIF' : '📷 PHOTO', previewX + 8, previewY + previewH / 2 + 4);
      }

      // Small preview window tech border
      ctx.strokeStyle = isHovered ? palette.main : (msg.isGif ? 'rgba(0, 240, 255, 0.45)' : 'rgba(0, 255, 170, 0.35)');
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(previewX, previewY, previewW, previewH, 5);
      ctx.stroke();

      // Tech Badge on Preview Window
      if (msg.isGif) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
        ctx.beginPath();
        ctx.roundRect(previewX + previewW - 27, previewY + 4, 23, 13, 3);
        ctx.fill();
        ctx.fillStyle = '#00f3ff';
        ctx.font = `800 9px 'Space Grotesk', sans-serif`;
        ctx.fillText('GIF', previewX + previewW - 23, previewY + 14);
      } else {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
        ctx.beginPath();
        ctx.roundRect(previewX + previewW - 22, previewY + 4, 18, 13, 3);
        ctx.fill();
        ctx.fillStyle = '#00ffaa';
        ctx.font = `800 8.5px 'Space Grotesk', sans-serif`;
        ctx.fillText('HD', previewX + previewW - 19, previewY + 14);
      }

      // Caption or reactions below the small preview window
      if (hasCaption) {
        const captionY = previewY + previewH + Math.floor(bodyGap * 0.85);
        if (rxWidth > 0) {
          ctx.font = `600 ${rxFontSize}px sans-serif`;
          ctx.fillStyle = '#ffb700';
          ctx.fillText(rxStr, rectX + nodeWidth - paddingX - rxWidth, captionY);
        }
        const availCaptionW = Math.max(10, nodeWidth - paddingX * 2 - (rxWidth > 0 ? rxWidth + 8 : 0));
        ctx.font = `600 ${baseFontSize}px 'Space Grotesk', sans-serif`;
        const displayCaption = fitText(ctx, msg.text, availCaptionW);
        ctx.fillStyle = isLatest ? '#ffffff' : '#e2e8f0';
        ctx.fillText(displayCaption, rectX + paddingX, captionY);
      } else if (rxWidth > 0) {
        const rxY = previewY + previewH + 13;
        ctx.font = `600 ${rxFontSize}px sans-serif`;
        ctx.fillStyle = '#ffb700';
        ctx.fillText(rxStr, rectX + paddingX, rxY);
      }
    } else {
      // 6. Regular Message Text & Reaction Badges
      const bodyY = dividerY + bodyGap;

      if (rxWidth > 0) {
        ctx.font = `600 ${rxFontSize}px sans-serif`;
        ctx.fillStyle = '#ffb700';
        ctx.fillText(rxStr, rectX + nodeWidth - paddingX - rxWidth, bodyY);
      }

      const availTextW = Math.max(10, nodeWidth - paddingX * 2 - (rxWidth > 0 ? rxWidth + 8 : 0));
      ctx.font = msg.isBlocked
        ? `italic 600 ${baseFontSize}px 'Space Grotesk', sans-serif`
        : `600 ${baseFontSize}px 'Space Grotesk', sans-serif`;
      const displayText = fitText(ctx, rawText, availTextW);

      ctx.fillStyle = msg.isBlocked ? '#ff4d6d' : (isLatest ? '#ffffff' : '#e2e8f0');
      ctx.fillText(displayText, rectX + paddingX, bodyY);
    }

    ctx.restore(); // Restores inner clip

    ctx.restore(); // Restores outer save
  }

  showInspectCard(msg) {
    if (!this.inspectCard) return;

    const palette = getUserColor(msg.username);
    this.inspectCard.dataset.messageId = msg.id;

    if (this.inspectAuthor) {
      this.inspectAuthor.textContent = msg.username;
      this.inspectAuthor.style.color = palette.main;
    }

    if (this.inspectTime) {
      const date = new Date(msg.timestamp);
      this.inspectTime.textContent = isNaN(date.getTime()) ? '' : `${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} (${formatRelativeTime(msg.timestamp)})`;
    }

    if (this.inspectText) {
      if (msg.isBlocked) {
        this.inspectText.textContent = msg.text || '[Notice: Message blocked]';
        this.inspectText.classList.add('inspect-blocked-text');
      } else {
        this.inspectText.classList.remove('inspect-blocked-text');
        this.inspectText.textContent = msg.text || (msg.isGif ? '🎬 GIF' : (msg.type === 'image' ? '📷 Photo' : ''));
      }
    }

    if (msg.isBlocked) {
      if (this.inspectImageWrap) {
        this.inspectImageWrap.classList.add('hidden');
      }
      if (this.inspectImage) {
        this.inspectImage.src = '';
        this.inspectImage.classList.remove('loading-full');
      }
      this.renderInspectReactions(msg.reactions);
      this.inspectCard.classList.remove('hidden');
      return;
    }

    const isImage = msg.type === 'image' || Boolean(msg.isGif);
    const fullUrl = msg.imageUrl || msg.imageData;
    const thumbUrl = msg.thumbUrl || msg.thumbData || fullUrl;

    if (isImage && (thumbUrl || fullUrl)) {
      if (this.inspectImage) {
        // 1. Immediately show thumbnail!
        this.inspectImage.src = thumbUrl || fullUrl;

        // 2. If thumbnail is distinct from fullUrl, load full image in background and swap
        if (fullUrl && fullUrl !== thumbUrl) {
          this.inspectImage.classList.add('loading-full');
          const preloader = new Image();
          preloader.src = fullUrl;
          preloader.onload = () => {
            if (this.inspectCard?.dataset.messageId === msg.id && this.inspectImage) {
              this.inspectImage.src = fullUrl;
              this.inspectImage.classList.remove('loading-full');
            }
          };
        } else {
          this.inspectImage.classList.remove('loading-full');
        }
      }

      if (this.inspectImageWrap) {
        this.inspectImageWrap.classList.remove('hidden');
      }
    } else {
      if (this.inspectImageWrap) {
        this.inspectImageWrap.classList.add('hidden');
      }
      if (this.inspectImage) {
        this.inspectImage.src = '';
        this.inspectImage.classList.remove('loading-full');
      }
    }

    this.renderInspectReactions(msg.reactions);
    this.inspectCard.classList.remove('hidden');
  }

  renderInspectReactions(reactions = []) {
    if (!this.inspectReactions) return;
    this.inspectReactions.innerHTML = '';
    reactions.forEach((r) => {
      const chip = document.createElement('span');
      chip.className = 'reaction-chip';
      chip.textContent = `${r.emoji} ${r.count}`;
      this.inspectReactions.appendChild(chip);
    });
  }

  startExpirationTicker() {
    setInterval(() => {
      // Clean up expired messages every 4 seconds if TTL is set
      if (this.messageTTL > 0 && this.messages.length > 0) {
        const now = Date.now();
        const expired = this.messages.filter((m) => {
          const created = new Date(m.timestamp).getTime();
          return now - created >= this.messageTTL;
        });

        if (expired.length > 0) {
          expired.forEach((m) => this.removeMessage(m.id));
        }
      }
    }, 4000);
  }
}
