// What the paper stub at the end of a game's row says (js/board.js): a status
// sticker, and under it the channel, the day, or both.
(function (root) {
  function stub(event, channel, now = new Date()) {
    const type = event?.status?.type || {};
    const detail = String(type.shortDetail || '');
    const date = new Date(event?.date);
    const dated = !Number.isNaN(date.getTime());
    if (type.state === 'in') {
      const status = detail.replace(' - ', ' ').replace(/^Halftime$/i, 'Half').replace(/^End of /i, 'End ');
      return { kind: 'live', status: status || 'Live', note: channel || '' };
    }
    if (type.state === 'post') {
      const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      return { kind: 'final', status: detail || 'Final', note: dated && date.toDateString() === yesterday.toDateString() ? 'Yesterday' : '' };
    }
    const off = /postponed|canceled|delayed|tbd/i.test(detail);
    const day = dated && date.toDateString() !== now.toDateString() ? date.toLocaleDateString('en-US', { weekday: 'short' }) : '';
    return {
      kind: 'soon',
      status: off || !dated ? detail : date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' '),
      note: [day, channel].filter(Boolean).join(' ')
    };
  }

  const api = { stub };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GameStub = api;
})(typeof self !== 'undefined' ? self : this);
