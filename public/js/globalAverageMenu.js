export function createGlobalAverageMenu(onChange, canOpen) {
  const trigger = document.getElementById("globalAverageMenuButton");
  const menu = document.getElementById("globalAverageMenu");
  const options = [...menu.querySelectorAll('[role="menuitemradio"]')];
  const initial = options[0].dataset.mode;
  let value = initial;

  function select(nextValue) {
    value = nextValue;
    for (const option of options) {
      option.setAttribute("aria-checked", String(option.dataset.mode === value));
    }
  }

  function open(option = options.find(item => item.dataset.mode === value)) {
    if (!canOpen()) return;
    menu.classList.remove("opens-up");
    menu.hidden = false;
    const bounds = menu.getBoundingClientRect();
    if (bounds.bottom > document.documentElement.clientHeight && bounds.height <= trigger.getBoundingClientRect().top) {
      menu.classList.add("opens-up");
    }
    trigger.setAttribute("aria-expanded", "true");
    option.focus({ preventScroll: true });
  }

  function close(restoreFocus = false) {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  trigger.addEventListener("click", () => {
    if (menu.hidden) open();
    else close();
  });

  trigger.addEventListener("keydown", event => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    open(event.key === "ArrowDown" ? options[0] : options.at(-1));
  });

  for (const option of options) {
    option.addEventListener("click", () => {
      const changed = option.dataset.mode !== value;
      select(option.dataset.mode);
      close(true);
      onChange(changed);
    });
  }

  menu.addEventListener("keydown", event => {
    const index = options.indexOf(event.target);
    const last = options.length - 1;
    let next;
    switch (event.key) {
      case "ArrowDown": next = (index + 1) % options.length; break;
      case "ArrowUp": next = index <= 0 ? last : index - 1; break;
      case "Home": next = 0; break;
      case "End": next = last; break;
      case "Escape":
        event.preventDefault();
        close(true);
        return;
      case "Tab":
        close(true);
        return;
      default: return;
    }
    event.preventDefault();
    options[next].focus({ preventScroll: true });
  });

  document.addEventListener("focusin", event => {
    if (!menu.hidden && event.target !== trigger && !menu.contains(event.target)) close();
  });
  document.addEventListener("click", event => {
    if (!menu.hidden && !trigger.contains(event.target) && !menu.contains(event.target)) close();
  });

  return {
    get value() { return value; },
    reset(available) {
      select(initial);
      close();
      if (available) trigger.setAttribute("aria-haspopup", "menu");
      else trigger.removeAttribute("aria-haspopup");
    },
  };
}
