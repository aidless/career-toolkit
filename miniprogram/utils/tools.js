// 五个工具的展示元数据（工具页与通用表单页共用，避免两处不一致）
'use strict';
var TOOLS = [
  { id: 'jd', name: 'JD 关键词提取', desc: '按词频从岗位描述里挑出高频词，规则提取，非语义理解。', tag: '词频' },
  { id: 'resume', name: '简历诊断', desc: '按 5 项规则清单检查简历文本，通过项 ×20 分。', tag: '清单' },
  { id: 'star', name: 'STAR 话术', desc: '把情境/任务/行动/结果四段套进模板，拼成一段叙述。', tag: '模板' },
  { id: 'quiz', name: '模拟面试题', desc: '从本地固定题库按方向随机抽 5 道题，可自评掌握率。', tag: '题库' },
  { id: 'offer', name: 'Offer 对比', desc: '固定口径算税前年现金与四年合计，不折股票流动性，不计税。', tag: '对比' }
];

function get(id) {
  for (var i = 0; i < TOOLS.length; i++) {
    if (TOOLS[i].id === id) return TOOLS[i];
  }
  return null;
}

module.exports = { TOOLS: TOOLS, get: get };