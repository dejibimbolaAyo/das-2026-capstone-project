
// Create an HTML element
export function el(tag, props = {}, children = []) {
  const element = document.createElement(tag);

  // Add attributes and properties
  for (const [key, value] of Object.entries(props)) {
    if (key === 'className') {
      element.className = value;
    } else if (key === 'text') {
      element.textContent = value;
    } else if (key.startsWith('on') && typeof value === 'function') {
      element.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key in element) {
      element[key] = value;
    } else {
      element.setAttribute(key, value);
    }
  }

  // Add child elements or text
  const childList = Array.isArray(children) ? children : [children];

  for (const child of childList) {
    if (child === null || child === undefined) {
      continue;
    }

    if (child instanceof Node) {
      element.appendChild(child);
    } else {
      element.appendChild(document.createTextNode(String(child)));
    }
  }

  return element;
}

// Format ticket prices from kobo to naira
export function formatPrice(priceCents) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0
  }).format(priceCents / 100);
}
