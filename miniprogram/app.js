// AI 求职工具箱 · 本地体验版（原生微信小程序）
App({
  globalData: {
    lastResult: null
  },
  onLaunch() {
    // 无登录态、无云端依赖；结果只在内存里传递给结果页
    this.globalData.lastResult = null
  }
})
