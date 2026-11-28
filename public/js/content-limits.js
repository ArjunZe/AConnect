// Content Limits & Word Filter Module for AConnect
// Supports comma-separated words from chatbar, HUD limits reminder indicator,
// dynamic message filtering, and [Notice: Message blocked] replacement.

export const STORAGE_WORDS_KEY = 'aconnect_blocked_words';
export const STORAGE_ENABLED_KEY = 'aconnect_limits_enabled';
export const BLOCKED_NOTICE_TEXT = '[Notice: Message blocked]';

/**
 * Parses a comma-separated string into unique, trimmed, lowercased words/phrases.
 * @param {string} rawString 
 * @returns {string[]}
 */
export function parseBlockedWords(rawString) {
  if (!rawString || typeof rawString !== 'string') return [];
  const words = rawString
    .split(',')
    .map(w => w.trim().toLowerCase())
    .filter(w => w.length > 0);
  return Array.from(new Set(words));
}

/**
 * Formats an array of words back into a comma-separated string.
 * @param {string[]} words 
 * @returns {string}
 */
export function formatBlockedWords(words) {
  if (!Array.isArray(words)) return '';
  return words.join(', ');
}

/**
 * Gets the raw comma-separated string from localStorage.
 * @returns {string}
 */
export function getSavedRawBlockedWords() {
  try {
    return localStorage.getItem(STORAGE_WORDS_KEY) || '';
  } catch (err) {
    return '';
  }
}

/**
 * Gets parsed array of saved blocked words from localStorage.
 * @returns {string[]}
 */
export function getSavedBlockedWords() {
  return parseBlockedWords(getSavedRawBlockedWords());
}

/**
 * Saves blocked words to localStorage (accepts comma-separated string or array).
 * @param {string|string[]} wordsOrString 
 */
export function saveBlockedWords(wordsOrString) {
  try {
    const rawString = Array.isArray(wordsOrString)
      ? formatBlockedWords(wordsOrString)
      : String(wordsOrString || '').trim();
    localStorage.setItem(STORAGE_WORDS_KEY, rawString);
  } catch (err) {
    console.warn('[Limits] Failed to save blocked words to localStorage:', err);
  }
}

/**
 * Checks whether content limits filtering is enabled.
 * @returns {boolean}
 */
export function isLimitsEnabled() {
  try {
    return localStorage.getItem(STORAGE_ENABLED_KEY) !== 'false';
  } catch (err) {
    return true;
  }
}

/**
 * Enables or disables content limits filtering.
 * @param {boolean} enabled 
 */
export function setLimitsEnabled(enabled) {
  try {
    localStorage.setItem(STORAGE_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch (err) {
    console.warn('[Limits] Failed to save enabled status to localStorage:', err);
  }
}

/**
 * Checks whether a given message text contains any of the configured blocked words.
 * Uses whole-word boundary for short tokens (<= 3 chars) to avoid false positives,
 * and substring containment for standard words and multi-word phrases.
 * @param {string} text 
 * @param {string[]} [customWords] 
 * @param {boolean} [customEnabled] 
 * @returns {boolean}
 */
export function isMessageBlocked(text, customWords = null, customEnabled = null) {
  const enabled = typeof customEnabled === 'boolean' ? customEnabled : isLimitsEnabled();
  if (!enabled) return false;
  if (!text || typeof text !== 'string') return false;

  const blockedWords = customWords || getSavedBlockedWords();
  if (!blockedWords || blockedWords.length === 0) return false;

  const lower = text.toLowerCase();
  return blockedWords.some(rawWord => {
    const w = rawWord.trim().toLowerCase();
    if (!w) return false;
    if (w.length <= 3) {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(^|[^a-zA-Z0-9_])${escaped}([^a-zA-Z0-9_]|$)`, 'i').test(text);
    }
    return lower.includes(w);
  });
}

/**
 * Transforms a message object: stashes raw decrypted text in `msg.rawText`,
 * and sets `msg.text = BLOCKED_NOTICE_TEXT` and `msg.isBlocked = true` if blocked.
 * If not blocked, preserves or restores `msg.rawText`.
 * @param {object} msg 
 * @param {string[]} [customWords] 
 * @param {boolean} [customEnabled] 
 * @returns {object}
 */
export function processMessageLimits(msg, customWords = null, customEnabled = null) {
  if (!msg) return msg;

  if (typeof msg.rawText === 'undefined') {
    msg.rawText = typeof msg.text === 'string' ? msg.text : '';
  }

  const textToCheck = msg.rawText;
  const blocked = isMessageBlocked(textToCheck, customWords, customEnabled);

  if (blocked) {
    msg.text = BLOCKED_NOTICE_TEXT;
    msg.isBlocked = true;
  } else {
    msg.text = msg.rawText;
    msg.isBlocked = false;
  }

  return msg;
}

/**
 * Re-evaluates content limits against all currently loaded messages in cloudEngine,
 * recalculates cloud positions and re-renders the canvas.
 * @param {object} cloudEngine 
 */
export function reapplyLimitsToAllMessages(cloudEngine) {
  if (!cloudEngine || !cloudEngine.messages) return;

  const currentWords = getSavedBlockedWords();
  const enabled = isLimitsEnabled();

  cloudEngine.messages.forEach(msg => {
    processMessageLimits(msg, currentWords, enabled);
  });

  cloudEngine.recalculateTargets();
  cloudEngine.requestRender();

  // If inspect popover is currently showing a message, update it live!
  if (cloudEngine.inspectCard && !cloudEngine.inspectCard.classList.contains('hidden')) {
    const currentMsgId = cloudEngine.inspectCard.dataset.messageId;
    const currentMsg = cloudEngine.messages.find(m => m.id === currentMsgId);
    if (currentMsg) {
      cloudEngine.showInspectCard(currentMsg);
    }
  }
}

/**
 * Updates the limits reminder indicator in the HUD header, its title, active class, and badge counter.
 */
export function updateLimitsHeaderUI() {
  const indicator = document.getElementById('contentLimitsIndicator');
  const badge = document.getElementById('limitsActiveBadge');
  if (!indicator) return;

  const words = getSavedBlockedWords();
  const enabled = isLimitsEnabled();
  const count = words.length;

  if (enabled && count > 0) {
    indicator.classList.add('limits-active');
    indicator.setAttribute('title', `Content Limits: Active (${count} words restricted). Configured via /limits <words> in chat.`);
    if (badge) {
      badge.textContent = String(count);
      badge.classList.remove('hidden');
    }
  } else {
    indicator.classList.remove('limits-active');
    indicator.setAttribute('title', `Content Limits: Inactive. Type /limits <word1, word2> in chat to restrict words.`);
    if (badge) {
      badge.textContent = '0';
      badge.classList.add('hidden');
    }
  }
}

/**
 * Handles chat commands in message input starting with /limits, /limit, or /block.
 * @param {string} inputText 
 * @param {object} cloudEngine 
 * @param {function(string, string): void} [showNotificationFn]
 * @returns {boolean} true if a command was handled, false otherwise
 */
export function handleLimitsChatCommand(inputText, cloudEngine, showNotificationFn) {
  if (!inputText || !inputText.startsWith('/')) return false;

  const trimmed = inputText.trim();
  const lower = trimmed.toLowerCase();

  // /limits or /limit -> print status & help guide in chat
  if (lower === '/limits' || lower === '/limit') {
    const words = getSavedBlockedWords();
    const enabled = isLimitsEnabled();
    const status = enabled ? 'Enabled' : 'Disabled';
    const wordsStr = words.length ? words.map(w => `"${w}"`).join(', ') : 'None';
    cloudEngine?.addMessage({
      id: `sys-${Date.now()}`,
      username: 'SYSTEM',
      text: `🛡️ Content Limits (${status}): [${wordsStr}]. Use /limits <word1, word2, ...> to block words, /limits clear to remove, /limits off to disable, /limits on to enable.`,
      type: 'system',
      timestamp: new Date().toISOString()
    });
    return true;
  }

  // /limits clear or /block clear
  if (lower === '/limits clear' || lower === '/limit clear' || lower === '/block clear' || lower === '/limits-clear') {
    saveBlockedWords('');
    updateLimitsHeaderUI();
    reapplyLimitsToAllMessages(cloudEngine);
    if (showNotificationFn) {
      showNotificationFn('🛡️ Limits Cleared', 'All restricted words removed.');
    }
    cloudEngine?.addMessage({
      id: `sys-${Date.now()}`,
      username: 'SYSTEM',
      text: '🛡️ Content Limits: All restricted words cleared.',
      type: 'system',
      timestamp: new Date().toISOString()
    });
    return true;
  }

  // /limits off
  if (lower === '/limits off' || lower === '/limit off') {
    setLimitsEnabled(false);
    updateLimitsHeaderUI();
    reapplyLimitsToAllMessages(cloudEngine);
    if (showNotificationFn) {
      showNotificationFn('🛡️ Limits Disabled', 'Word filter is now off.');
    }
    cloudEngine?.addMessage({
      id: `sys-${Date.now()}`,
      username: 'SYSTEM',
      text: '🛡️ Content Limits: Word filter disabled.',
      type: 'system',
      timestamp: new Date().toISOString()
    });
    return true;
  }

  // /limits on
  if (lower === '/limits on' || lower === '/limit on') {
    setLimitsEnabled(true);
    updateLimitsHeaderUI();
    reapplyLimitsToAllMessages(cloudEngine);
    const count = getSavedBlockedWords().length;
    if (showNotificationFn) {
      showNotificationFn('🛡️ Limits Active', `Word filter enabled (${count} words).`);
    }
    cloudEngine?.addMessage({
      id: `sys-${Date.now()}`,
      username: 'SYSTEM',
      text: `🛡️ Content Limits: Word filter enabled (${count} words active).`,
      type: 'system',
      timestamp: new Date().toISOString()
    });
    return true;
  }

  // /limits list or /limits show
  if (lower === '/limits list' || lower === '/limits show') {
    const words = getSavedBlockedWords();
    const enabled = isLimitsEnabled();
    const status = enabled ? 'Enabled' : 'Disabled';
    const wordsStr = words.length ? words.map(w => `"${w}"`).join(', ') : 'None';
    cloudEngine?.addMessage({
      id: `sys-${Date.now()}`,
      username: 'SYSTEM',
      text: `🛡️ Content Limits (${status}): [${wordsStr}]`,
      type: 'system',
      timestamp: new Date().toISOString()
    });
    return true;
  }

  // /limits <comma-separated words> or /block <comma-separated words>
  const limitsMatch = trimmed.match(/^\/(?:limits|limit|block)\s+(.+)$/i);
  if (limitsMatch) {
    const rawWords = limitsMatch[1].trim();
    saveBlockedWords(rawWords);
    setLimitsEnabled(true);
    updateLimitsHeaderUI();
    reapplyLimitsToAllMessages(cloudEngine);
    const words = getSavedBlockedWords();
    if (showNotificationFn) {
      showNotificationFn('🛡️ Limits Updated', `${words.length} restricted word(s) active.`);
    }
    cloudEngine?.addMessage({
      id: `sys-${Date.now()}`,
      username: 'SYSTEM',
      text: `🛡️ Content Limits updated with ${words.length} word(s): ${words.map(w => `"${w}"`).join(', ')}. Messages containing these words are now blocked.`,
      type: 'system',
      timestamp: new Date().toISOString()
    });
    return true;
  }

  return false;
}

/**
 * Initializes Content Limits HUD reminder indicator.
 * @param {object} cloudEngine 
 * @param {function(string, string): void} [showNotificationFn] 
 */
export function initContentLimitsUI(cloudEngine, showNotificationFn) {
  // Initial HUD reminder status
  updateLimitsHeaderUI();
}
