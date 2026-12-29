// Cheerio Select 2 and CSS Select 5 still call DomUtils.isTag. DomUtils 4
// removed this re-export, but DOMHandler continues to own the same predicate.
export * from 'domutils-upstream';
export { isTag } from 'domhandler';
