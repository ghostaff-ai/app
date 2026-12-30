// The fields a headless browser does not draw a list or a calendar for: `<select>` and the date and time inputs. The
// person's tap on one is not played; what it holds goes to the phone, which shows its own control, and the answer is
// set in the page with the events a person's own change fires. The functions here run in the page, as source text.

import { DATE_FIELDS, type ControlMessage } from '@ghostaff/shared';

/** What a phone may send for a date field: `2026-12-30`, `18:05`, `2026-12`, `2026-12-30T18:05`, or empty to clear it. */
export const DATE_VALUE = /^(\d{4}-\d{2}(-\d{2}(T\d{2}:\d{2})?)?|\d{2}:\d{2})?$/;

/** What the phone needs of a control, without its number. */
export type Described = ControlMessage extends infer C ? (C extends unknown ? Omit<C, 'id'> : never) : never;

/**
 * The control at a point of the phone's screen, or null: into open shadow roots and same-origin frames. A page wider
 * than the phone is drawn scaled, so the point is first brought to the page's own pixels.
 */
export const controlAtExpression = (x: number, y: number) => `(() => {
  const view = window.visualViewport;
  let x = ${x} / view.scale + view.offsetLeft;
  let y = ${y} / view.scale + view.offsetTop;
  let root = document;
  let el = null;
  for (let depth = 0; depth < 32; depth++) {
    const hit = root.elementFromPoint(x, y);
    if (!hit || hit === el) break;
    el = hit;
    if (el.shadowRoot) { root = el.shadowRoot; continue; }
    if (el.tagName !== 'IFRAME' && el.tagName !== 'FRAME') break;
    let inner = null;
    try { inner = el.contentDocument; } catch (e) {}
    if (!inner) break;
    const box = el.getBoundingClientRect();
    x -= box.left + el.clientLeft;
    y -= box.top + el.clientTop;
    root = inner;
  }
  if (!el) return null;
  const select = el.closest('select');
  if (select) return select.matches(':disabled') ? null : select;
  if (el.tagName !== 'INPUT' || !${JSON.stringify(DATE_FIELDS)}.includes(el.type)) return null;
  return el.matches(':disabled') || el.readOnly ? null : el;
})()`;

/** Focuses the control, as the tap would, and says what the phone needs to show its own. */
export const DESCRIBE_FUNCTION = `function () {
  this.focus();
  // A label may hold the field itself, and a <select>'s text is every option it has.
  const words = this.labels && this.labels[0] ? this.labels[0].cloneNode(true) : null;
  if (words) words.querySelectorAll('select, input, textarea, button').forEach((e) => e.remove());
  const named = (words && words.textContent.trim()) || this.getAttribute('aria-label') || '';
  const label = named.trim().replace(/\\s+/g, ' ').slice(0, 120);
  if (this.tagName === 'INPUT') return { kind: 'date', label, field: this.type, value: this.value };
  const options = Array.from(this.options, (o, index) => {
    const group = o.parentElement && o.parentElement.tagName === 'OPTGROUP' ? o.parentElement : null;
    return {
      index,
      label: (o.label || o.text).trim().slice(0, 200),
      group: group ? group.label : null,
      selected: o.selected,
      disabled: o.disabled || !!(group && group.disabled),
      hidden: o.hidden,
    };
  });
  return { kind: 'select', label, multiple: this.multiple, options: options.filter((o) => !o.hidden).map(({ hidden, ...o }) => o) };
}`;

/** Selects the options at these indexes and no other. */
export const CHOOSE_FUNCTION = `function (indexes) {
  if (!this.isConnected) return;
  const before = Array.from(this.options, (o) => o.selected).join();
  if (this.multiple) Array.from(this.options).forEach((o, i) => { o.selected = indexes.includes(i); });
  else if (indexes.length === 1 && this.options[indexes[0]] && !this.options[indexes[0]].disabled) this.selectedIndex = indexes[0];
  if (Array.from(this.options, (o) => o.selected).join() === before) return;
  this.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  this.dispatchEvent(new Event('change', { bubbles: true }));
}`;

/** Sets a date field's value through the browser's own setter: React replaces the element's and would not see the change. */
export const FILL_FUNCTION = `function (value) {
  if (!this.isConnected || this.value === value) return;
  const own = this.ownerDocument.defaultView.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(own, 'value').set.call(this, value);
  this.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  this.dispatchEvent(new Event('change', { bubbles: true }));
}`;
