import { app, dialog, utilityProcess } from 'electron'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const mode = process.argv.at(-1)
const data = app.getPath('userData')
const report = join(data, `smoke-${mode}.json`)
const draftDownloadPath = join(data, 'browser-drafts-smoke.json')
const backupLocation = join(data, '..', `${data.split(/[\\/]/).at(-1)}-备份`)
mkdirSync(backupLocation, { recursive: true })
dialog.showOpenDialog = async (_window, { title }) => ({ canceled: false, filePaths: [/恢复|旧版/.test(title)
  ? join(backupLocation, readdirSync(backupLocation).find((name) => name.endsWith('.paipiange-backup')))
  : backupLocation] })
dialog.showMessageBox = async () => ({ response: 1 })
const credential = 'synthetic-desktop-check'
const options = { encoding: 'utf8' }
let holdFixture = false, calls = 0, backend
const fork = utilityProcess.fork.bind(utilityProcess)
utilityProcess.fork = (...args) => (backend = fork(...args))
const fixture = createServer((_request, response) => {
  calls++
  response.writeHead(200, { 'Content-Type': 'text/event-stream' })
  response.write('data: {"choices":[{"delta":{"content":"测试流一"}}]}\n\n')
  const finish = holdFixture ? undefined : setTimeout(() => response.end('data: {"choices":[{"delta":{"content":"测试流二"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'), 1400)
  response.on('close', () => clearTimeout(finish))
})
await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve))
const model = `http://127.0.0.1:${fixture.address().port}/v1`
const fail = (error) => { writeFileSync(report, JSON.stringify({ ok: false, error: String(error) }, null, 2)); fixture.close(); app.quit() }
const timer = setTimeout(() => fail(new Error('Electron smoke timed out')), 30_000)
let externalRequests = []
let draftDownload = null
app.once('browser-window-created', (_event, win) => {
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    try { if (new URL(details.url).hostname !== '127.0.0.1') externalRequests.push(details.url) } catch {}
    callback({})
  })
  win.webContents.session.on('will-download', (_event, item) => {
    item.setSavePath(draftDownloadPath)
    draftDownload = new Promise((resolve) => item.once('done', (_doneEvent, state) => resolve(state)))
  })
  win.webContents.once('did-finish-load', async () => {
    try {
      const debuggerSession = win.webContents.debugger
      debuggerSession.attach('1.3')
      await debuggerSession.sendCommand('Emulation.setDeviceMetricsOverride', { width: 1280, height: 774, deviceScaleFactor: 1, mobile: false })
      const result = await win.webContents.executeJavaScript(`(async (mode, model, credential) => {
        const check = (pass, message) => { if (!pass) throw new Error(message) }
        const call = (path, options) => fetch('/api/paipiange.' + path, options)
        const post = (path, body, signal) => call(path, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body), signal})
        let health
        for(let i=0; i<75; i++) {
          try { const reply=await call('health'); if(reply.ok){health=await reply.json(); break} } catch {}
          await new Promise(r=>setTimeout(r,200))
        }
        check(health?.ok && !health.database, 'backend health or local path exposure')
        check(typeof require === 'undefined' && typeof process === 'undefined', 'unexpected Node access')
        check(document.title === '拍片哥工作台' && document.querySelector('.pa-root'), 'workbench renderer missing')
        const list = await (await call('creations')).json()
        if (mode==='restored') {
          check(list.creations.some(x=>x.title==='独立版验收草稿') && !list.creations.some(x=>x.title==='恢复前的新增草稿'), 'backup content was not switched')
          const {backends} = await (await call('backends')).json()
          check(!backends.some(x=>x.name==='本机传输夹具'), 'credentials should not be restored')
          return {ok:true, restored:true, credentialsExcluded:true}
        }
        if(mode==='reopen') {
          check(list.creations.some(x=>x.title==='独立版验收草稿'), 'SQLite draft missing after restart')
          check((await call('projects').then((reply) => reply.json())).projects.some((item) => item.name==='离线项目中心验收' && item.itemCount===1), 'project missing after restart')
          const {backends} = await (await call('backends')).json()
          check(backends.some(x=>x.name==='本机传输夹具' && x.text.apiKey==='' && x.text.hasApiKey), 'credential redaction or restore failed')
          check((await post('creations',{studio:'article',title:'恢复前的新增草稿',topic:'虚构素材',content:'保留在原工作区'})).status===201, 'post-snapshot draft')
          const restored = await post('desktop.backup.restore', {})
          const receipt = await restored.json()
          check(restored.ok && receipt.files >= 2, 'stage restore: ' + JSON.stringify(receipt))
          return {ok:true, reopen:true, credentialRedaction:true, restoreStaged:true}
        }
        let created = await post('creations',{studio:'article',title:'独立版验收草稿',topic:'虚构素材',content:'本地测试，不是生成结果'})
        check(created.status===201, 'create draft')
        const createdBody = await created.json()
        const projectReply = await post('projects', {name:'离线项目中心验收', description:'虚构验收项目'})
        check(projectReply.status===201, 'create project')
        const project = (await projectReply.json()).project
        const attached = await post('project.item', {projectId:project.id, creationId:createdBody.creation.id})
        check(attached.status===200 && (await attached.json()).project.itemCount===1, 'attach creation to project')
        const projectList = await call('projects')
        check((await projectList.json()).projects.some((item) => item.id===project.id && item.lastCreationId===createdBody.creation.id), 'project list')
        check((await post('health', {})).status===405, 'method allowlist')
        check((await call('missing')).status===404, 'route allowlist')
        check((await post('video.enqueue',{topic:'测试',engine:'muse2api'})).status===409, 'remote video boundary')
        const form = new FormData(); form.append('file',new File(['test bytes'], '中文验收.txt', {type:'text/plain'}))
        const uploaded = await call('asset.upload', {method:'POST',body:form})
        const {asset} = await uploaded.json()
        check(uploaded.status===201 && asset.name==='中文验收.txt' && asset.sizeBytes===10, 'UTF-8 multipart file')
        const ranged=await call('asset?id='+asset.id,{headers:{Range:'bytes=2-5'}})
        check(ranged.status===206 && ranged.headers.get('content-range')==='bytes 2-5/10' && await ranged.text()==='st b','range read')
        const deletedAsset = await call('asset.delete?id='+asset.id,{method:'POST'})
        check(deletedAsset.ok && (await deletedAsset.json()).ok, 'asset soft delete')
        const trash = await call('assets.trash')
        check(trash.ok && (await trash.json()).assets.some((item) => item.id===asset.id), 'asset trash list')
        const restoredAsset = await call('asset.restore?id='+asset.id,{method:'POST'})
        check(restoredAsset.ok && (await restoredAsset.json()).ok, 'asset restore')
        const purgedAsset = await call('asset.purge?id='+asset.id,{method:'POST'})
        check(purgedAsset.ok && (await purgedAsset.json()).ok, 'asset purge')
        const templatePost = await post('templates',{name:'虚构离线验收模板',description:'虚构样例',promptTemplate:'围绕 {topic} 写一段虚构说明'})
        const templateBody = await templatePost.json()
        check(templatePost.status===201 && templateBody.template?.id, 'template create')
        const templateList = await (await call('templates')).json()
        check(templateList.templates.some((item) => item.id===templateBody.template.id && item.name==='虚构离线验收模板'), 'template list')
        const templateExport = await (await call('templates.export')).json()
        check(templateExport.kind==='paipiange-templates' && templateExport.templates.some((item) => item.name==='虚构离线验收模板'), 'template export')
        const templateDelete = await call('templates?id='+templateBody.template.id,{method:'DELETE'})
        check(templateDelete.ok && (await templateDelete.json()).ok, 'template delete')
        const inspPost = await post('inspirations',{title:'虚构离线灵感',description:'虚构样例',promptTemplate:'虚构提示',category:'通用'})
        check(inspPost.status===201 && (await inspPost.json()).inspiration?.id, 'inspiration create')
        const inspList = await (await call('inspirations')).json()
        check(inspList.inspirations.some((item) => item.title==='虚构离线灵感'), 'inspiration list')
        const promptCatalog = await (await call('catalog.prompts?limit=1')).json()
        check(Array.isArray(promptCatalog.items) && promptCatalog.items.length===1 && promptCatalog.total>100, 'offline prompt catalog')
        const museCatalog = await (await call('catalog.muse?limit=1')).json()
        check(Array.isArray(museCatalog.items) && museCatalog.items.length===1 && museCatalog.total>100, 'offline Muse prompt catalog')
        const welfareCatalog = await (await call('catalog.welfare?tab=software&limit=1')).json()
        check(Array.isArray(welfareCatalog.items) && welfareCatalog.items.length===1 && welfareCatalog.total>0, 'offline tool welfare catalog')
        const gzhStyles = await (await call('gzh.styles')).json()
        check(JSON.stringify(gzhStyles).length>50 && Array.isArray(gzhStyles.styles), 'offline gzh styles: '+JSON.stringify(gzhStyles).slice(0,120))
        const gzhPost = await post('gzh.projects',{topic:'虚构离线验收选题',generateImages:false,autoSyncWechatDraft:false})
        const gzhBody = await gzhPost.json()
        check(gzhPost.status===200 && gzhBody.project?.id, 'gzh project create')
        const gzhDetail = await (await call('gzh.project?id='+gzhBody.project.id)).json()
        check(gzhDetail.project?.id===gzhBody.project.id && Array.isArray(gzhDetail.project.steps) && Array.isArray(gzhDetail.project.sources) && gzhDetail.project.article===null, 'gzh project detail')
        const gzhDelete = await call('gzh.project.delete?id='+gzhBody.project.id,{method:'POST'})
        check(gzhDelete.ok && (await gzhDelete.json()).ok, 'gzh project delete')
        const gzhProjects = await (await call('gzh.projects')).json()
        check(Array.isArray(gzhProjects.projects), 'gzh project list')
        const comicStyles = await (await call('comic.styles')).json()
        check(JSON.stringify(comicStyles).length>50, 'offline comic styles')
        const comicProjects = await (await call('comic.projects')).json()
        check(Array.isArray(comicProjects.projects), 'comic project list')
        const storybookPost = await post('storybook.create',{settings:{protagonistName:'虚构小星',description:'虚构验收角色',ageBand:'3-6',theme:'magical-forest',customTheme:'',style:'watercolor',requestedPages:6,textBackendId:'',textModel:'',imageBackendId:'',imageModel:'',consistency:'text-only',imageUnitPrice:null}})
        const storybookBook = await storybookPost.json()
        check(storybookPost.status===200 && storybookBook.id, 'storybook project create')
        const storybookDetail = await (await call('storybook.detail?id='+storybookBook.id)).json()
        check(storybookDetail.book?.id===storybookBook.id && storybookDetail.pages?.length===0 && storybookDetail.progress?.total===7, 'storybook project detail')
        const storybookDelete = await call('storybook.delete',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({bookId:storybookBook.id,expectedRevision:storybookBook.revision})})
        check(storybookDelete.ok && (await storybookDelete.json()).ok, 'storybook project delete')
        const storybookList = await (await call('storybook.list')).json()
        check(Array.isArray(storybookList.items) && typeof storybookList.total==='number', 'storybook library list')
        const ecomPost = await post('ecom.products',{name:'虚构验收水杯',price:'¥59',sellingPoints:['虚构卖点']})
        const ecomBody = await ecomPost.json()
        check(ecomPost.status===200 && ecomBody.product?.id, 'ecom product create')
        const ecomList = await (await call('ecom.products')).json()
        check(ecomList.products.some((item) => item.id===ecomBody.product.id), 'ecom product list')
        const ecomDelete = await call('ecom.products?id='+ecomBody.product.id,{method:'DELETE'})
        check(ecomDelete.ok && (await ecomDelete.json()).products.length===0, 'ecom product delete')
        const compliance = await (await post('ecom.compliance',{text:'全网第一，立竿见影！'})).json()
        check(compliance.passed===false && compliance.count>=2, 'ecom local compliance check')
        const publishPost = await post('publish',{creationId:createdBody.creation.id,platform:'xiaohongshu'})
        const publishBody = await publishPost.json()
        check(publishPost.status===201 && publishBody.item?.id, 'publish item create')
        const publishStatus = await call('publish.status?id='+publishBody.item.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'ready'})})
        check(publishStatus.ok && (await publishStatus.json()).item.status==='ready', 'publish status transition')
        const publishDetail = await (await call('publish.detail?id='+publishBody.item.id)).json()
        check(publishDetail.attempts.length>=1 && publishDetail.versions.length>=1 && Array.isArray(publishDetail.checklist), 'publish detail history')
        const hotspotSettings = await (await call('hotspot.settings')).json()
        check(typeof hotspotSettings.settings?.enabled==='boolean' && !JSON.stringify(hotspotSettings).includes('apiKey'), 'hotspot offline settings')
        const hotspotFavorites = await (await call('hotspot.favorites')).json()
        check(Array.isArray(hotspotFavorites.items ?? hotspotFavorites.favorites) || typeof hotspotFavorites==='object', 'hotspot favorites list')
        const wechatAccounts = await (await call('wechat.accounts')).json()
        check(Array.isArray(wechatAccounts.accounts), 'wechat account summary')
        const added=await post('backend',{name:'本机传输夹具',kind:'llm-text',text:{baseUrl:model,model:'synthetic',apiKey:credential}})
        const config=await added.json()
        check(added.status===201 && config.backend.text.apiKey==='', 'backend setup or redaction: '+added.status)
        const providers = await call('textgen.providers')
        const registry = await providers.json()
        check(providers.ok && registry.providers.includes(config.backend.id) && registry.models[config.backend.id]?.includes('synthetic') && !JSON.stringify(registry).includes(credential), 'text model registry')
        const modelRegistryReply = await call('models.registry')
        const modelRegistry = await modelRegistryReply.json()
        const fixtureEntry = modelRegistry.entries?.find((item) => item.backendId === config.backend.id)
        check(modelRegistryReply.ok && fixtureEntry?.configured && fixtureEntry.capabilities.textChat && fixtureEntry.capabilities.textVision && fixtureEntry.capabilities.local && !JSON.stringify(modelRegistry).includes(credential), 'model capability registry')
        const abort = new AbortController()
        const started = await post('textgen.generate', {topic:'虚构验收',studio:'article',provider:config.backend.id,model:'synthetic'}, abort.signal)
        const reader = started.body.getReader()
        const first = await reader.read()
        check(new TextDecoder().decode(first.value).includes('测试流一'), 'incremental text stream')
        abort.abort()
        let cancelled = false
        try { await reader.read() } catch { cancelled=true }
        check(cancelled, 'renderer cancellation')
        const backendAbort = new AbortController()
        const backendStarted = await post('textgen.generate', {topic:'虚构验收',studio:'article',backendId:config.backend.id}, backendAbort.signal)
        const backendReader = backendStarted.body.getReader()
        const backendFirst = await backendReader.read()
        check(new TextDecoder().decode(backendFirst.value).includes('测试流一'), 'immediate backendId stream')
        backendAbort.abort()
        try { await backendReader.read() } catch { /* expected */ }
        const exported = await post('desktop.backup.export', {directory:'ignored'})
        const receipt = await exported.json()
        check(exported.ok && receipt.name.endsWith('.paipiange-backup') && receipt.files>=2, 'desktop export: ' + JSON.stringify(receipt))
        const inspected = await post('desktop.backup.inspect', {directory:'ignored'})
        const summary = await inspected.json()
        check(inspected.ok && summary.schema>0 && summary.records.creations>=1 && summary.missing===0 && !JSON.stringify(summary).includes(credential), 'read-only legacy preflight')
        document.querySelector('button[aria-label="设置中心"]').click()
        await new Promise((resolve) => setTimeout(resolve, 200))
        const backupControls = [...document.querySelectorAll('.pa-desktop-backup-actions button')].map((b) => ({ label: b.textContent.trim(), height: b.getBoundingClientRect().height }))
        check(['导出备份', '预检旧版数据', '导入旧版数据', '导出浏览器草稿', '导入浏览器草稿'].every(label => backupControls.some(b => b.label===label && Math.round(b.height)>=44)), 'backup controls not present or too small: '+JSON.stringify(backupControls))
        const archiveReply = await call('desktop.videoarchive')
        const archive = await archiveReply.json()
        check(archiveReply.ok && Array.isArray(archive.items) && typeof archive.note === 'string' && archive.note.includes('只读'), 'desktop video archive route')
        document.querySelector('button[aria-label="作品与素材"]').click()
        await new Promise((resolve) => setTimeout(resolve, 250))
        const historySubTab = [...document.querySelectorAll('.pa-subtabs__item')].find((button) => button.textContent.trim() === '创作记录')
        check(!!historySubTab, 'history subtab missing')
        historySubTab.click()
        await new Promise((resolve) => setTimeout(resolve, 250))
        const archiveTab = [...document.querySelectorAll('.pa-record-tab')].find((button) => button.textContent.trim() === '历史视频项目')
        check(!!archiveTab, 'desktop video archive tab missing')
        archiveTab.click()
        await new Promise((resolve) => setTimeout(resolve, 350))
        check(!!document.querySelector('.pa-archive-note') && document.querySelector('.pa-archive-note').textContent.includes('只读'), 'desktop video archive panel missing')
        const archiveRefresh = document.querySelector('.pa-archive-note button')
        check(!!archiveRefresh && Math.round(archiveRefresh.getBoundingClientRect().height) >= 44, 'archive refresh target too small')
        localStorage.setItem('paipiange.studio-draft.video', JSON.stringify({title:'虚构验收视频草稿',topic:'虚构主题',content:'第一段',style:'暖色手绘',requirement:'来源：公众号工坊定稿文章，已转为本地基础视频草稿',tags:['基础视频'],videoMusic:true,videoMultiScene:true,videoSceneCount:3,videoVoice:'zh-CN-XiaoxiaoNeural'}))
        document.querySelector('button[aria-label="AI 视频工坊"]').click()
        await new Promise((resolve) => setTimeout(resolve, 350))
        const titleInput = document.querySelector('input[placeholder="例如：春日品牌故事初稿"]')
        const topicInput = document.querySelector('textarea[placeholder^="例如：以江南春日为主题"]')
        check(titleInput?.value === '虚构验收视频草稿' && topicInput?.value === '虚构主题', 'desktop basic video draft restore')
        const styleLabel = [...document.querySelectorAll('.pa-field')].find((label) => label.querySelector('span')?.textContent === '内容风格')
        const styleSelect = styleLabel?.querySelector('select')
        const requirementInput = document.querySelector('input[placeholder^="画面内容、镜头风格"]')
        check(styleSelect?.value === '' && requirementInput?.value.includes('参考风格：暖色手绘'), 'desktop basic video style normalization')
        const engineLabel = [...document.querySelectorAll('.pa-field')].find((label) => label.querySelector('span')?.textContent === '生成引擎')
        const engineSelect = engineLabel?.querySelector('select')
        const engineOptions = [...(engineSelect?.options ?? [])].map((option) => ({ value: option.value, disabled: option.disabled }))
        check(engineSelect?.value === 'llm' && engineOptions.some((o) => o.value === 'remotion' && o.disabled) && engineOptions.some((o) => o.value === 'muse2api' && o.disabled), 'desktop video engine boundary: '+JSON.stringify(engineOptions))
        const submitButton = document.querySelector('.pa-studio-submit')
        check(submitButton?.textContent.includes('开始生成视频') && !document.body.textContent.includes('Merziller'), 'desktop local video submit wiring')
        check(Math.round(submitButton.getBoundingClientRect().height) >= 44, 'video submit target too small')
        const musicLabel = [...document.querySelectorAll('.pa-toggle-row')].find((label) => label.textContent.includes('背景配乐'))
        const musicInput = musicLabel?.querySelector('input[type=checkbox]')
        const voiceLabel = [...document.querySelectorAll('.pa-field')].find((label) => label.querySelector('span')?.textContent === '旁白音色')
        const voiceSelect = voiceLabel?.querySelector('select')
        check(!!musicInput && musicInput.checked && !musicInput.disabled && !!voiceSelect && voiceSelect.disabled, 'desktop basic video music/voice defaults')
        const navLabels = ['首页','AI 创作','AI 视频工坊','Muse 创作','电商带货','手绘漫画','专属童话书','公众号工坊','模板与提示词','作品与素材','发布与数据','工具羊毛','关于','设置中心']
        const visited = []
        for (const label of navLabels) {
          const button = document.querySelector('button[aria-label="' + label + '"]')
          check(!!button, 'nav entry missing: ' + label)
          button.click()
          await new Promise((resolve) => setTimeout(resolve, 220))
          const rootText = document.querySelector('.pa-root')?.innerText?.trim() ?? ''
          check(rootText.length > 10 && !rootText.includes('页面遇到问题'), 'workspace render failed: ' + label)
          visited.push(label)
        }
        document.querySelector('button[aria-label="首页"]')?.click()
        return {ok:true, sqliteWrite:true, formData:true, range:true, streamingFixture:true, cancelled:true, legacyPreflight:true, videoArchive:true, basicVideoDraft:true, localVideoSubmit:true, offlineMatrix:true, visitedWorkspaces:visited.length, controls:document.querySelectorAll('button').length}
      })(${JSON.stringify(mode)},${JSON.stringify(model)},${JSON.stringify(credential)})`)
      if (mode === 'create') {
        if (externalRequests.length) throw new Error('External renderer requests are not offline-safe: ' + JSON.stringify(externalRequests))
        result.externalRequests = externalRequests.length
        holdFixture = true
        const before = calls
        const id = await win.webContents.executeJavaScript(`(async () => {
          const api = (route, options) => fetch('/api/paipiange.' + route, options).then(r => r.json())
          const {backends} = await api('backends')
          const {task} = await api('textgen.enqueue', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({topic:'虚构恢复验收',studio:'article',backendId:backends.find(b=>b.name==='本机传输夹具').id,model:'synthetic'})})
          for (let i=0; i<50; i++) {
            const data = await api('task?id='+task.id)
            if (data.task.result.text === '测试流一') return task.id
            await new Promise(r=>setTimeout(r,50))
          }
          throw new Error('Queued fixture did not persist partial text')
        })()`)
        if (calls !== before + 1 || !backend?.kill()) throw new Error('Could not terminate the active backend')
        holdFixture = false
        await win.webContents.executeJavaScript(`(async id => {
          const call = (route, options) => fetch('/api/paipiange.' + route, options).then(r => r.json())
          for (let i=0; i<100; i++) {
            await new Promise(r=>setTimeout(r,80))
            const health = await call('desktop.status')
            if (health.state !== 'ready' || !health.interrupted?.paused) continue
            const {task} = await call('task?id='+id)
            if (task.status !== 'paused' || task.result.text !== '测试流一' || task.attempt !== 1) throw new Error('Interrupted task was not preserved')
            await call('task.resume', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})})
            for (let j=0; j<80; j++) {
              const {task: current} = await call('task?id='+id)
              if (current.status === 'success' && current.result.text === '测试流一测试流二' && current.attempt === 2) return
              await new Promise(r=>setTimeout(r,80))
            }
            throw new Error('Resumed fixture did not finish')
          }
          throw new Error('Backend did not recover')
        })(${JSON.stringify(id)})`)
        if (calls !== before + 2) throw new Error('Worker recovery replayed a request before resume')
        result.backendRecovery = true
        win.close()
        if (win.isDestroyed() || win.isVisible()) throw new Error('Window was not hidden to tray')
        app.emit('second-instance')
        if (!win.isVisible()) throw new Error('Second instance handler did not show the window')
        result.tray = true
        const layout = await win.webContents.executeJavaScript(`({ width: innerWidth, height: innerHeight, overflow: document.documentElement.scrollWidth > innerWidth })`)
        if (layout.width !== 1280 || layout.height !== 774 || layout.overflow) throw new Error(`1280×774 layout failed: ${JSON.stringify(layout)}`)
        await debuggerSession.sendCommand('Emulation.setDeviceMetricsOverride', { width: 440, height: 700, deviceScaleFactor: 1, mobile: false })
        try {
          await debuggerSession.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
          await new Promise((resolve) => setTimeout(resolve, 250))
          const small = await win.webContents.executeJavaScript(`({ width: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, visible: !!document.querySelector('.pa-root') })`)
          if (small.width > 500 || small.overflow || !small.reduced || !small.visible) throw new Error(`Narrow reduced-motion layout failed: ${JSON.stringify(small)}`)
          result.layouts = [layout, small]
        } finally { debuggerSession.detach() }

        await win.webContents.executeJavaScript(`(async () => {
          const nav = [...document.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === '设置中心')
          if (!nav) throw new Error('settings navigation missing for browser drafts')
          nav.click()
          await new Promise((resolve) => setTimeout(resolve, 300))
          localStorage.setItem('paipiange.template.imagePick', 'synthetic-image-pick')
          localStorage.setItem('paipiange.studio-draft.smoke', '{"title":"虚构浏览器草稿"}')
          const button = [...document.querySelectorAll('button')].find((item) => item.textContent?.includes('导出浏览器草稿'))
          if (!button || Math.round(button.getBoundingClientRect().height) < 44) throw new Error('browser draft export button missing or too small')
          button.click()
          for (let i = 0; i < 60; i++) {
            const statuses = [...document.querySelectorAll('[role=status]')].map((item) => item.textContent ?? '')
            if (statuses.some((text) => text.includes('已导出'))) return
            await new Promise((resolve) => setTimeout(resolve, 80))
          }
          const statuses = [...document.querySelectorAll('[role=status]')].map((item) => item.textContent ?? '')
          throw new Error('browser draft export status missing: ' + JSON.stringify({ statuses, keys: [localStorage.getItem('paipiange.template.imagePick'), localStorage.getItem('paipiange.studio-draft.smoke')] }))
        })()`)
        if (!draftDownload) throw new Error('browser draft export did not start a download')
        const draftState = await draftDownload
        if (draftState !== 'completed') throw new Error('browser draft download did not complete: ' + draftState)
        const draftBundle = JSON.parse(readFileSync(draftDownloadPath, 'utf8'))
        if (draftBundle.format !== 'paipiange-browser-drafts' || draftBundle.version !== 1
          || draftBundle.entries['paipiange.template.imagePick'] !== 'synthetic-image-pick'
          || draftBundle.entries['paipiange.studio-draft.smoke'] !== '{"title":"虚构浏览器草稿"}') throw new Error('browser draft export bundle invalid')
        const draftImport = await win.webContents.executeJavaScript(`(async (bundleText) => {
          localStorage.removeItem('paipiange.template.imagePick')
          localStorage.removeItem('paipiange.studio-draft.smoke')
          const input = document.querySelector('input[type=file][accept*="json"]')
          if (!input) throw new Error('browser draft import input missing')
          const transfer = new DataTransfer()
          transfer.items.add(new File([bundleText], 'browser-drafts-smoke.json', { type: 'application/json' }))
          input.files = transfer.files
          input.dispatchEvent(new Event('change', { bubbles: true }))
          for (let i = 0; i < 100; i++) {
            const statuses = [...document.querySelectorAll('[role=status]')].map((item) => item.textContent ?? '')
            if (statuses.some((text) => text.includes('已导入'))) {
              if (localStorage.getItem('paipiange.template.imagePick') !== 'synthetic-image-pick'
                || localStorage.getItem('paipiange.studio-draft.smoke') !== '{"title":"虚构浏览器草稿"}') throw new Error('browser draft import values mismatch')
              localStorage.removeItem('paipiange.template.imagePick')
              localStorage.removeItem('paipiange.studio-draft.smoke')
              return { imported: true, status: statuses.find((text) => text.includes('已导入')) }
            }
            await new Promise((resolve) => setTimeout(resolve, 80))
          }
          const statuses = [...document.querySelectorAll('[role=status]')].map((item) => item.textContent ?? '')
          throw new Error('browser draft import status missing: ' + JSON.stringify({ statuses, files: input.files?.length, keys: [localStorage.getItem('paipiange.template.imagePick'), localStorage.getItem('paipiange.studio-draft.smoke')] }))
        })(${JSON.stringify(JSON.stringify(draftBundle))})`)
        if (!draftImport?.imported) throw new Error('browser draft round trip failed')
        result.browserDrafts = true

        if (!existsSync(join(data, 'credentials.key'))) throw new Error('DPAPI wrapped key missing')
        for (const file of ['paipiange.sqlite', 'paipiange.sqlite-wal']) {
          const path = join(data, 'workspace', file)
          if (existsSync(path) && readFileSync(path).includes(credential)) throw new Error('plaintext credential stored in SQLite')
        }
      }
      if (mode === 'restored') {
        const originals = readdirSync(data).filter((name) => name.startsWith('workspace-before-restore-'))
        if (originals.length !== 1 || !existsSync(join(data, originals[0], 'paipiange.sqlite'))) throw new Error('Original workspace missing after restore')
        result.originalPreserved = true
      }
      writeFileSync(report, JSON.stringify(result, null, 2), options)
      clearTimeout(timer)
      fixture.close()
      app.quit()
    } catch (cause) { clearTimeout(timer); fail(cause) }
  })
})
await import('./main.mjs')
