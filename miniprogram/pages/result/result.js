const rules = require('../../utils/localRules')

Page({
  data: { result: null, plain: '' },
  onShow() {
    const result = getApp().globalData.lastResult || null
    this.setData({ result: result, plain: result ? rules.toPlainText(result) : '' })
  },
  copy() {
    if (!this.data.plain) return
    wx.setClipboardData({ data: this.data.plain, success: () => wx.showToast({ title: '已复制', icon: 'success' }) })
  },
  goTools() { wx.switchTab({ url: '/pages/tools/tools' }) }
})