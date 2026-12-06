const { contextBridge, ipcRenderer, webUtils } = require('electron');
const inv = (name) => (...args) => ipcRenderer.invoke(name, ...args);
const listeners = {};
for (const ch of ['ev', 'agents', 'cmd', 'shown', 'system', 'setup', 'usage', 'voice']) {
  ipcRenderer.on(ch, (_e, payload) => (listeners[ch] || []).forEach((fn) => fn(payload)));
}
contextBridge.exposeInMainWorld('cd', {
  init: inv('init'), load: inv('agent:load'), send: inv('send'), stop: inv('stop'), perm: inv('perm'), clear: inv('clear'),
  saveAgent: inv('agent:save'), duplicateAgent: inv('agent:duplicate'), deleteAgent: inv('agent:delete'), reorder: inv('agent:reorder'),
  setSettings: inv('settings:set'), chooseFolder: inv('chooseFolder'), openExternal: inv('openExternal'), reveal: inv('reveal'), backup: inv('backup'),
  mcpList: inv('mcp:list'), mcpAdd: inv('mcp:add'), mcpRemove: inv('mcp:remove'), skills: inv('skills:list'), check: inv('env:check'), removeRule: inv('rules:remove'),
  addonSearch: inv('addons:search'), addonInstalled: inv('addons:installed'), addonInstall: inv('addons:install'), addonUninstall: inv('addons:uninstall'), recsRun: inv('recs:run'), recsDismiss: inv('recs:dismiss'),
  setupInstall: inv('setup:install'), setupLogin: inv('setup:login'), setupCode: inv('setup:code'), setupCancel: inv('setup:cancel'), setupCmd: inv('setup:cmd'),
  codeSave: inv('code:save'), codeSaveMany: inv('code:saveMany'), fileRead: inv('file:read'), fileOpen: inv('file:open'), fileReveal: inv('file:reveal'), fileCopyOut: inv('file:copyOut'), folderOpen: inv('folder:open'),
  apikeyStatus: inv('apikey:status'), apikeySave: inv('apikey:save'), apikeyRemove: inv('apikey:remove'),
  ollamaStatus: inv('ollama:status'), ollamaInstall: inv('ollama:install'), ollamaPull: inv('ollama:pull'), ollamaCancel: inv('ollama:cancel'),
  chatsList: inv('chats:list'), chatsOpen: inv('chats:open'), chatsPatch: inv('chats:patch'), chatsDelete: inv('chats:delete'), chatsSearch: inv('chats:search'), chatsExport: inv('chats:export'), storageInfo: inv('storage:info'),
  attachPick: inv('attach:pick'), patchAgent: inv('agent:patch'), createFolder: inv('folder:create'), pathFor: (f) => { try { return webUtils.getPathForFile(f); } catch { return ''; } },
  voiceStart: inv('voice:start'), voiceStop: inv('voice:stop'), voiceCancel: inv('voice:cancel'), voiceStatus: inv('voice:status'), voiceLocales: inv('voice:locales'), voiceSettings: inv('voice:settings'), voiceSelftest: inv('voice:selftest'),
  templatesList: inv('templates:list'), templatesAdd: inv('templates:add'),
  themeBg: inv('themeBg'), systemDark: inv('systemDark'),
  on: (ch, fn) => { (listeners[ch] = listeners[ch] || []).push(fn); },
});
