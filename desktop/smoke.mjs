import { app, dialog } from 'electron'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const mode = process.argv.at(-1)
const data = app.getPath('userData')
const report = join(data, `smoke-${mode}.json`)
const backupLocation = join(data, '..', `${data.split(/[\\/]/).at(-1)}-备份`)
mkdirSync(backupLocation, { recursive: true })
dialog.showOpenDialog = async (_window, { title }) => ({ canceled: false, filePaths: [title.includes('恢复')
  ? join(backupLocation, readdirSync(backupLocation).find((name) => name.endsWith('.paipiange-backup')))
  : backupLocation] })
dialog.showMessageBox = async () => ({ response: 1 })
const credential = 'synthetic-desktop-check'
const options = { encoding: 'utf8' }
const fixture = createServer((_request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/event-stream' })
  response.write('data: {"choices":[{"delta":{"content":"测试流一"}}]}\n\n')
  const finish = setTimeout(() => response.end('data: {"choices":[{"delta":{"content":"测试流二"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'), 1400)
  response.on('close', () => clearTimeout(finish))
})
await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve))
const model = `http://127.0.0.1:${fixture.address().port}/v1`
const fail = (error) => { writeFileSync(report, JSON.stringify({ ok: false, error: String(error) }, null, 2)); fixture.close(); app.quit() }
const timer = setTimeout(() => fail(new Error('Electron smoke timed out')), 30_000)
app.once('browser-window-created', (_event, win) => {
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
        const added=await post('backend',{name:'本机传输夹具',kind:'llm-text',text:{baseUrl:model,model:'synthetic',apiKey:credential}})
        const config=await added.json()
        check(added.status===201 && config.backend.text.apiKey==='', 'backend setup or redaction: '+added.status)
        const abort = new AbortController()
        const started = await post('textgen.generate', {topic:'虚构验收',studio:'article',provider:config.backend.id,model:'synthetic'}, abort.signal)
        const reader = started.body.getReader()
        const first = await reader.read()
        check(new TextDecoder().decode(first.value).includes('测试流一'), 'incremental text stream')
        abort.abort()
        let cancelled = false
        try { await reader.read() } catch { cancelled=true }
        check(cancelled, 'renderer cancellation')
        const exported = await post('desktop.backup.export', {directory:'ignored'})
        const receipt = await exported.json()
        check(exported.ok && receipt.name.endsWith('.paipiange-backup') && receipt.files>=2, 'desktop export: ' + JSON.stringify(receipt))
        document.querySelector('button[aria-label="设置中心"]').click()
        await new Promise((resolve) => setTimeout(resolve, 200))
        const backupControls = [...document.querySelectorAll('.pa-desktop-backup-actions button')].map((b) => ({ label: b.textContent.trim(), height: b.getBoundingClientRect().height }))
        check(backupControls.some((b) => b.label==='导出备份' && Math.round(b.height)>=44), 'backup controls not present or too small: '+JSON.stringify(backupControls))
        return {ok:true, sqliteWrite:true, formData:true, range:true, streamingFixture:true, cancelled:true, controls:document.querySelectorAll('button').length}
      })(${JSON.stringify(mode)},${JSON.stringify(model)},${JSON.stringify(credential)})`)
      if (mode === 'create') {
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
