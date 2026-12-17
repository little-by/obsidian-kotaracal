// A minimal DOM host for the plugin's own settings renderer. No account,
// vault, storage or network implementation is provided.
function add(root, tag, attrs = {}) {
  const el = root.ownerDocument.createElement(tag);
  root.append(el);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "text") el.textContent = value;
    else if (key === "cls") el.className = value;
    else el.setAttribute(key, value);
  }
  return el;
}
Object.assign(HTMLElement.prototype, {
  createEl(tag, attrs) { return add(this, tag, attrs); },
  createSpan(cls) { return add(this, "span", typeof cls === "string" ? {cls} : cls); },
  createDiv(cls) { return add(this, "div", typeof cls === "string" ? {cls} : cls); },
  empty() { this.replaceChildren(); },
  addClass(cls) { this.classList.add(cls); },
  setText(value) { this.textContent = value; },
  appendText(value) { this.append(value); },
});

export class Modal {}
export class Notice { constructor(text) { throw Error(text); } }
export class Setting {
  constructor(parent) {
    this.row = add(parent, "div", {cls:"setting-item"});
    const text = add(this.row, "div", {cls:"setting-item-info"});
    this.name = add(text, "strong");
    this.desc = add(text, "div", {cls:"setting-item-description"});
    this.control = add(this.row, "div", {cls:"setting-item-control"});
  }
  setName(s) { this.name.textContent = s; return this; }
  setDesc(s) { this.desc.textContent = s; return this; }
  setHeading() { return this; }
  render(tag, fn, type) {
    const field = add(this.control, tag, type ? {type} : {});
    const control = {
      inputEl:field, selectEl:field,
      setValue(s) { field.value=s; return this; },
      setPlaceholder(s) { field.placeholder=s; return this; },
      setButtonText(s) { field.textContent=s; return this; },
      addOption(value,text) { add(field,"option",{value,text}); return this; },
      addOptions(opts) { for(const [k,v] of Object.entries(opts)) this.addOption(k,v); return this; },
      onClick() { return this; }, onChange() { return this; },
      setLimits() { return this; }, setDynamicTooltip() { return this; },
    };
    fn(control);
    return this;
  }
  addButton(fn) { return this.render("button",fn); }
  addText(fn) { return this.render("input",fn); }
  addToggle(fn) { return this.render("input",fn,"checkbox"); }
  addDropdown(fn) { return this.render("select",fn); }
  addSlider(fn) { return this.render("input",fn,"range"); }
}
