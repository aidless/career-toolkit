var tools = require('../../utils/tools')
Page({
  data: { tools: tools.TOOLS },
  openTool(e) {
    wx.navigateTo({ url: '/pages/tool/tool?id=' + e.currentTarget.dataset.id })
  },
  openGuide() {
    wx.switchTab({ url: '/pages/guide/guide' })
  }
})