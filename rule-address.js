globalThis.ruleAddress = {
  pagePrefix: 'ad-page:',
  historyPrefix: 'ad-history:',
  legacyPrefix: 'ad-rule:',

  page(url) {
    if (!url || !URL.canParse(url)) return null;
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin + parsed.pathname;
  },

  text(value) {
    return value.trim().replace(/\s+/gu, ' ').toLowerCase();
  },

  isRuleKey(key) {
    return key.startsWith(this.pagePrefix) || key.startsWith(this.historyPrefix) ||
      key.startsWith(this.legacyPrefix);
  }
};
