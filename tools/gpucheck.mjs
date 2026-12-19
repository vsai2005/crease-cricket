import { graphicsChrome } from './graphicsChrome.mjs';
const browser = await graphicsChrome();
await browser.close();
