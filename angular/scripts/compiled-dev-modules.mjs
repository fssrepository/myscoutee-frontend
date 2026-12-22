import assert from 'node:assert/strict';
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
// Follow the current watch output only. Old hashed chunks can occupy many GB.
export function compiledDevModules(directory) {
 const dir=resolve(directory),files=readdirSync(dir),exports=new Map(),seen=new Set();
 const latest=prefix=>files.filter(f=>f.startsWith(prefix)&&f.endsWith('.js')).sort((a,b)=>statSync(resolve(dir,b)).mtimeMs-statSync(resolve(dir,a)).mtimeMs)[0];
 const load=file=>import(pathToFileURL(resolve(dir,file)).href);
 const queue=['main.js'];
 while(queue.length){
  const file=queue.pop();if(seen.has(file))continue;seen.add(file);
  const source=readFileSync(resolve(dir,file),'utf8');
  for(const m of source.matchAll(/(?:from\s+|import\()"\.\/([^"?]+\.js)"/g))queue.push(m[1]);
  const block=source.slice(source.lastIndexOf('export {'));
  const workspace = /^\/\/ src\/app\//m.test(source);
  for(const m of block.matchAll(/^\s+(\w+)(?: as (\w+))?,?$/gm)){
   const name=m[2]??m[1];
   if(workspace || !exports.has(name)) exports.set(name,file);
  }
 }
 // Angular can keep the concrete service private to its adapter chunk.
 // Look up the same constructor that the application uses in that case.
 async function symbol(name) {
  const registry = name.startsWith('Local') ? 'LOCAL_ADAPTER_TYPES' : name.startsWith('Http') ? 'HTTP_ADAPTER_TYPES' : null;
  if (registry && name.endsWith('Service') && exports.has(registry)) {
   const types = (await load(exports.get(registry)))[registry];
   if (Object.hasOwn(types, name)) return types[name];
  }
  const file=exports.get(name);
  assert.ok(file, `Current compiled export: ${name}`);
  return (await load(file))[name];
 }
 return {latest,load,symbol};
}

// Both DOM fixtures use the application's control registry with isolated services.
export async function formFlowProviders(symbol) {
 const [config, controls, upload, translations, i18n] = await Promise.all(
  ['appConfig', 'FORM_FLOW_CONTROLS', 'UI_IMAGE_UPLOAD', 'provideUiTranslations', 'I18nService'].map(symbol));
 const registry = config.providers.find(provider => provider.provide === controls);
 assert.ok(registry, 'Application form controls');
 return [registry, translations(i18n), {provide: upload, useValue: {}},
  {provide: i18n, useValue: {revision: () => 0, translate: key => key, currentLanguage: () => 'hu'}}];
}
