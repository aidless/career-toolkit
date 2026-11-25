const api = require('../../utils/api')
const rules = require('../../utils/localRules')
const toolMeta = require('../../utils/tools')

Page({
  data: {
    id: '', title: '', desc: '',
    text: '', textA: '', textB: '', s: '', t: '', a: '', r: '',
    role: 'backend', roleLabel: '后端开发', roles: [], roleLabels: [],
    busy: false, err: '', result: null, plain: '', source: '', elapsedMs: 0
  },
  onLoad(options) {
    const meta = toolMeta.get(options.id) || toolMeta.TOOLS[0]
    this.setData({
      id: meta.id, title: meta.name, desc: meta.desc,
      roles: rules.ROLE_KEYS,
      roleLabels: rules.ROLE_KEYS.map(k => rules.ROLE_LABELS[k])
    })
    wx.setNavigationBarTitle({ title: meta.name })
  },
  onText(e) { this.setData({ text: e.detail.value }) },
  onTextA(e) { this.setData({ textA: e.detail.value }) },
  onTextB(e) { this.setData({ textB: e.detail.value }) },
  onS(e) { this.setData({ s: e.detail.value }) },
  onT(e) { this.setData({ t: e.detail.value }) },
  onA(e) { this.setData({ a: e.detail.value }) },
  onR(e) { this.setData({ r: e.detail.value }) },
  onRole(e) {
    const idx = Number(e.detail.value)
    this.setData({ role: this.data.roles[idx], roleLabel: this.data.roleLabels[idx] })
  },
  run() {
    const d = this.data
    if ((d.id === 'jd' || d.id === 'resume') && !d.text.trim()) {
      this.setData({ err: '请先粘贴文本。', result: null }); return
    }
    if (d.id === 'offer' && (!d.textA.trim() || !d.textB.trim())) {
      this.setData({ err: '请填写两个方案。', result: null }); return
    }
    this.setData({ busy: true, err: '', result: null, plain: '' })
    api.runTool(d.id, { text: d.text, textA: d.textA, textB: d.textB, s: d.s, t: d.t, a: d.a, r: d.r, role: d.role })
      .then(out => {
        getApp().globalData.lastResult = out.result
        this.setData({
          busy: false, result: out.result, plain: rules.toPlainText(out.result),
          source: out.source === 'backend' ? '后端返回' : '本地规则',
          elapsedMs: out.elapsedMs
        })
      })
      .catch(err => {
        this.setData({ busy: false, err: '运行出错：' + (err && err.message ? err.message : '未知错误') })
      })
  },
  copy() {
    if (!this.data.plain) return
    wx.setClipboardData({ data: this.data.plain, success: () => wx.showToast({ title: '已复制', icon: 'success' }) })
  },
  openResult() {
    if (!this.data.result) return
    wx.navigateTo({ url: '/pages/result/result' })
  }
})