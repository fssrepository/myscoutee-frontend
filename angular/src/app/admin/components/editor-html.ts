import createDOMPurify from 'dompurify';
import { escapeHtmlAttribute } from '../../shared/core/common/app-static-data';

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

function createEditorPurifier() {
  // Keep the editors' local image schemes scoped to image sources and to this instance.
  const purifier = createDOMPurify(window);
  purifier.addHook('uponSanitizeAttribute', (node, attribute) => {
    if (node.nodeName === 'IMG' && attribute.attrName === 'src' && /^(?:blob|indexeddb):/i.test(attribute.attrValue)) {
      attribute.forceKeepAttr = true;
    }
  });
  return purifier;
}

let editorPurifier: ReturnType<typeof createEditorPurifier> | undefined;

export function editorFragment(html: string): DocumentFragment {
  editorPurifier ??= createEditorPurifier();
  return editorPurifier.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style'],
    FORBID_ATTR: ['style'],
    RETURN_DOM_FRAGMENT: true
  });
}

export function clipboardImageHtml(text: string, allowLocal: boolean): string | null {
  const image = /^data:image\//i.test(text)
    || (allowLocal && /^(?:blob|indexeddb):/i.test(text))
    || /^blob:https?:\/\//i.test(text)
    || /^\/(?:api\/)?media\/public\?[^\s<>"']+$/i.test(text)
    || /^https?:\/\/[^\s<>"']+\/(?:api\/)?media\/public\?[^\s<>"']+$/i.test(text)
    || /^https?:\/\/[^\s<>"']+\.(?:png|jpe?g|gif|webp|avif|svg)(?:\?[^\s<>"']*)?$/i.test(text);
  return image ? `<img src="${escapeHtmlAttribute(text)}" alt="">` : null;
}

export function formatHtmlFragment(value: string | null | undefined): string {
  const html = value?.trim() ?? '';
  if (!html || typeof document === 'undefined') {
    return '';
  }
  return Array.from(editorFragment(html).childNodes).flatMap(node => formatNode(node, '')).join('\n');
}

function formatNode(node: ChildNode, indent: string): string[] {
  if (!(node instanceof HTMLElement)) {
    const text = normalizedText(node);
    return text ? [`${indent}${text}`] : [];
  }
  const tag = node.localName;
  const attributes = Array.from(node.attributes, attribute => ` ${attribute.name}="${escapeHtmlAttribute(attribute.value)}"`).join('');
  const opening = `${indent}<${tag}${attributes}>`;
  if (VOID_TAGS.has(tag)) {
    return [opening];
  }
  const children = Array.from(node.childNodes).filter(child => child.nodeType !== Node.TEXT_NODE || child.textContent?.trim());
  if (!children.length || (children.length === 1 && children[0].nodeType === Node.TEXT_NODE)) {
    return [`${opening}${children.length ? normalizedText(children[0]) : ''}</${tag}>`];
  }
  return [opening, ...children.flatMap(child => formatNode(child, indent + '  ')), `${indent}</${tag}>`];
}

function normalizedText(node: ChildNode): string {
  return escapeHtmlAttribute(node.textContent!.replace(/\s+/g, ' ').trim());
}
