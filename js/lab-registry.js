/* ==========================================================================
   苏州大学物理虚拟实验室 · 36 实验完整注册表与插件管理中心
   完整收录 https://phylab.suda.edu.cn/22510/list.htm 全部 36 项普通物理实验
   ========================================================================== */
(function (global) {
  'use strict';

  const CATEGORIES = [
    { id: 'all',       name: '全部实验',     color: '#48e5c2' },
    { id: 'em',        name: '电磁学与示波器', color: '#4da3ff' },
    { id: 'optics',    name: '光学与近代物理', color: '#c084fc' },
    { id: 'mechanics', name: '力学与声学',    color: '#fbbf24' },
    { id: 'thermal',   name: '热学实验',     color: '#fb7185' }
  ];

  const EXPERIMENTS = [
    // ---------- 一、电磁学与示波器 (13) ----------
    {
      id: 'oscilloscope-1', code: 'EM-01', category: 'em',
      title: '示波器的使用（一）', status: 'ready', builtin: true,
      sourceUrl: 'https://phylab.suda.edu.cn/e8/75/c22510a452725/page.htm',
      instruments: ['GW GOS-6031 示波器', '交直流信号源', 'DF2175A 有效值电压表'],
      summary: '示波器基本操作、触发同步、光标测交流峰峰值/周期/频率、DC+GND 测直流电压、毫伏表测有效值。'
    },
    {
      id: 'oscilloscope-2', code: 'EM-02', category: 'em',
      title: '示波器的使用（二）', status: 'ready', builtin: true,
      sourceUrl: 'https://phylab.suda.edu.cn/e8/76/c22510a452726/page.htm',
      instruments: ['GW GOS-6031 示波器', 'SIGLENT SDG1010', 'ZX21a 电阻箱', '十进电容箱', '交直流信号源'],
      summary: '双踪法测 RC 串联电路相位差、X-Y 模式利用李萨如图形与切点数测频率。'
    },
    {
      id: 'hysteresis', code: 'EM-03', category: 'em',
      title: '示波器观察磁滞回线', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/77/c22510a452727/page.htm',
      instruments: ['GW GOS-6031 示波器', '磁滞回线实验仪', '样品铁芯线圈', 'RC 积分回路'],
      summary: '利用示波器 X-Y 模式观察铁磁材料基本磁化曲线与饱和磁滞回线，测定矫顽力 Hc 与剩磁 Br。'
    },
    {
      id: 'rlc-transient', code: 'EM-04', category: 'em',
      title: 'RLC 暂态过程研究', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/ff/0a/c22510a524042/page.htm',
      instruments: ['GW GOS-6031 示波器', 'SIGLENT SDG1010', 'RLC 暂态电阻/电感/电容箱'],
      summary: '方波激励下观测 RC 充放电时间常数 τ 及 RLC 欠阻尼、临界阻尼、过阻尼暂态过程。'
    },
    {
      id: 'rlc-resonance', code: 'EM-05', category: 'em',
      title: 'RLC 串联谐振电路', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/ff/08/c22510a524040/page.htm',
      instruments: ['SIGLENT SDG1010', 'GW GOS-6031 / 交流毫伏表', 'RLC 串联谐振实验箱'],
      summary: '扫频测量串联谐振频率 f0、幅频与相频特性曲线，计算通频带 Δf 与品质因数 Q。'
    },
    {
      id: 'dc-bridge', code: 'EM-06', category: 'em',
      title: '用直流电桥测量电阻', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/00/82/c22510a524418/page.htm',
      instruments: ['自组惠斯通电桥 (3×ZX21a)', 'AC5/1 检流计', 'MOTECH LPS-305 电源', '滑线变阻器'],
      summary: '利用自组惠斯通电桥与跃接法调平衡，交换法消除比例臂系统误差，并测定电桥灵敏度 S。'
    },
    {
      id: 'kelvin-bridge', code: 'EM-07', category: 'em',
      title: '双臂电桥测低电阻', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/71/c22510a452721/page.htm',
      instruments: ['QJ44 凯尔文双臂电桥 (0.2级)', '四端低阻铜棒', '快速熔断器', '螺旋测微器'],
      summary: '采用 C1/P1/P2/C2 四端接法消除接触与引线电阻，精确测铜棒电阻率与快速熔断器低阻值。'
    },
    {
      id: 'potentiometer', code: 'EM-08', category: 'em',
      title: '电势差计及其使用', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/74/c22510a452724/page.htm',
      instruments: ['学生型直流电势差计', 'BC7 标准电池', 'AC5/1 检流计', 'SPD3303D 电源', '3×ZX21a 电阻箱'],
      summary: '完成工作电流标准化 (I₀=10mA)，用补偿法无分流误差测干电池电动势 Ex、内阻 rx 与灵敏度 S。'
    },
    {
      id: 'galvanometer', code: 'EM-09', category: 'em',
      title: '灵敏电流计的研究', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/0b/10/c22510a461584/page.htm',
      instruments: ['AC15 复射式光电检流计', '3×ZX21a 电阻箱', '双刀换向开关 K₂', '阻尼开关'],
      summary: '观测欠阻尼/临界阻尼/过阻尼光斑运动并测外临界电阻，用等偏法逐差求内阻 Rg 与电流常数 Ki。'
    },
    {
      id: 'iv-curve', code: 'EM-10', category: 'em',
      title: '电子元件伏安特性的测量和修正', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/00/80/c22510a524416/page.htm',
      instruments: ['SIGLENT SPD3303D 电源', 'C31-A/V 0.5级镜面表', '滑线变阻器', '电子元件板(稳压管)'],
      summary: '对比电流表内接法与外接法系统误差及修正，测绘稳压二极管第一、三象限伏安特性曲线。'
    },
    {
      id: 'pn-junction', code: 'EM-11', category: 'em',
      title: 'PN 结物理特性研究', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/ff/07/c22510a524039/page.htm',
      instruments: ['FD-PN-4 PN结物理特性测定仪', 'TIP31 共基极三极管', 'LF356 微电流运放', '恒温油浴'],
      summary: '测 0.30~0.49V 扩散电流-结电压曲线，用线性/幂函数/指数三模型最小二乘拟合对比求玻尔兹曼常数 k。'
    },
    {
      id: 'hall-effect', code: 'EM-12', category: 'em',
      title: '霍尔效应测磁感应强度', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/ff/05/c22510a524037/page.htm',
      instruments: ['VAA 双路恒流电源', 'GHL-1 通电螺线管磁场测定仪', '集成霍尔探棒', '双刀换向开关'],
      summary: '四组对称换向消除 4 种副效应，测绘螺线管轴线 B-x 分布与 1% 均匀区，线性拟合求霍尔灵敏度 KH。'
    },
    {
      id: 'dielectric', code: 'EM-13', category: 'em',
      title: '电磁学实验-介电常数', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/0b/13/c22510a461587/page.htm',
      instruments: ['DF2826 LCR 数字电桥', '中国苏州大学 SDK 介电常数测试仪', 'DF3300 十进频率计', '固/液电极'],
      summary: '电桥法测聚四氟乙烯 εr、变间距线性回归求空气 ε₀ 与分布电容 C分、LC 频率法测环己烷 εr。'
    },

    // ---------- 二、光学与近代物理 (7) ----------
    {
      id: 'spectrometer', code: 'OP-01', category: 'optics',
      title: '分光计的调节和棱镜角的测定', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/7a/c22510a452730/page.htm',
      instruments: ['精密分光计 (1′双游标)', '汞灯光源', '平面反光镜', '60° 三棱镜'],
      summary: '1/2 各半调节法调平分光计，支持自准直法 (A=180°-φ) 与分束法 (A=φ/2) 双游标测棱镜顶角 A。'
    },
    {
      id: 'grating', code: 'OP-02', category: 'optics',
      title: '用透射光栅测定光波波长', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/7e/c22510a452734/page.htm',
      instruments: ['精密分光计 (1′双游标)', '透射光栅 (300线/mm)', '汞灯光源'],
      summary: '利用绿线 546.1nm 测光栅常数 d，测定汞灯蓝线与双黄线 (576.96/579.07nm) 波长及角色散率 D。'
    },
    {
      id: 'michelson', code: 'OP-03', category: 'optics',
      title: '迈克尔逊干涉仪的调节和使用', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/7f/c22510a452735/page.htm',
      instruments: ['迈克尔逊干涉仪 (0.0001mm)', '20W 低压钠灯', '微调手轮'],
      summary: '调出等倾干涉同心圆环，单向消空程计数 Δk=50 环涌出/陷入，测定钠灯波长 λ=589.3nm。'
    },
    {
      id: 'newton-rings', code: 'OP-04', category: 'optics',
      title: '用牛顿环干涉测透镜的曲率半径', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/7d/c22510a452733/page.htm',
      instruments: ['读数显微镜 (0.01mm)', '牛顿环仪', '20W 低压钠灯'],
      summary: '单向消空程测第 3~12 级暗环左右位置，用 m-n=5 逐差法求平凸透镜曲率半径 R。'
    },
    {
      id: 'lcd-eo', code: 'OP-05', category: 'optics',
      title: '液晶电光效应与显示原理', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/7c/c22510a452732/page.htm',
      instruments: ['ZKY-LCDEO-2 液晶实验仪', 'TDS 1012B 示波器视图', '10×10 液晶矩阵'],
      summary: '测常白 TN 液晶 23 点电光曲线与阈值/关断电压、静态时间响应 Δt₁/Δt₂、视角对比度与动态点阵。'
    },
    {
      id: 'planck', code: 'OP-06', category: 'optics',
      title: '普朗克常量的测定', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/7b/c22510a452731/page.htm',
      instruments: ['ZKY-GD-4 光电效应仪', '高压汞灯', '五色滤光片 (365~577nm)', '10⁻¹³A 微电流表'],
      summary: '测汞灯 5 条谱线反向遏止电压 U₀，作 U₀–ν 线性回归求普朗克常量 h=eK 与阴极逸出功 W。'
    },
    {
      id: 'millikan', code: 'OP-07', category: 'optics',
      title: '电磁学实验-油滴实验', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/0b/12/c22510a461586/page.htm',
      instruments: ['OM99 微机密立根油滴仪', 'PTS-1001 黑白 CCD 监视器', '高压平衡电源'],
      summary: '平衡法调控油滴静止与 1.50mm 匀速下落计时，用斯托克斯滑移修正公式验证电荷量子化并测元电荷 e。'
    },

    // ---------- 三、力学与声学 (11) ----------
    {
      id: 'sound-speed', code: 'MC-01', category: 'mechanics',
      title: '声速测量', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/72/c22510a452722/page.htm',
      instruments: ['SV-DH 声速测定仪', '超声信号源', 'GW GOS-6031 示波器', '游标微调鼓轮'],
      summary: '采用驻波共振干涉法与相位比较法（李萨如椭圆）测超声波波长并计算空气中声速。'
    },
    {
      id: 'length-measure', code: 'MC-02', category: 'mechanics',
      title: '长度测量', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/79/c22510a452729/page.htm',
      instruments: ['50分度游标卡尺 (0.02mm)', '螺旋测微计 (0.01mm)', '铜管与小钢珠'],
      summary: '游标卡尺与千分尺零点误差修正及放大读数，测铜管内外径/高与钢珠直径及体积不确定度。'
    },
    {
      id: 'pendulum', code: 'MC-03', category: 'mechanics',
      title: '单摆法测量重力加速度', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/91/d5/c22510a561621/page.htm',
      instruments: ['单摆测量仪 (≤5°限位)', 'FB213A 毫秒计时计数仪', '光电门与游标卡尺'],
      summary: '小摆角下用 FB213A 测 10 周期累积时间，测定苏州本地重力加速度 g 并完成全量不确定度合成。'
    },
    {
      id: 'torsion-pendulum', code: 'MC-04', category: 'mechanics',
      title: '扭摆法测定物体的转动惯量', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/91/d6/c22510a561622/page.htm',
      instruments: ['TH-I 型转动惯量测试仪', '扭摆仪与光电门', '圆柱/圆筒/球/细杆滑块'],
      summary: '标定扭转常数 k 与空盘 I₀，测不同刚体转动惯量，移动双滑块间距 d 验证平行轴定理。'
    },
    {
      id: 'shm', code: 'MC-05', category: 'mechanics',
      title: '简谐振动的研究', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/0b/0c/c22510a461580/page.htm',
      instruments: ['焦利秤弹簧振子', '5g 砝码组 (1~8个)', '50周期电子秒表', '天平'],
      summary: '测不同负载下 50 次简谐振动周期，由 T²–m 线性回归测定弹簧劲度系数 k 与有效质量系数 C≈1/3。'
    },
    {
      id: 'pohl-resonance', code: 'MC-06', category: 'mechanics',
      title: '受迫振动的研究-波尔共振仪', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/0b/0d/c22510a461581/page.htm',
      instruments: ['BG-2 型波尔共振仪', '电磁涡流阻尼器 (0~3档)', '频闪灯与相位刻度盘'],
      summary: '对数减缩法测阻尼系数 β，扫频测绘三档阻尼下幅频 A–ω/ω₀ 与相频 φ–ω/ω₀ 特性曲线。'
    },
    {
      id: 'string-vibration', code: 'MC-07', category: 'mechanics',
      title: '弦振动的研究', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/6f/c22510a452719/page.htm',
      instruments: ['FD-SWE-II 弦驻波实验仪', '数显机械振动源', '可动刀口与砝码组'],
      summary: '调节频率与张力观察弦线驻波波腹与波节，作 lgλ–lgT 直线验证斜率 1/2 并测弦线线密度 ρ。'
    },
    {
      id: 'young-modulus', code: 'MC-08', category: 'mechanics',
      title: '杨氏模量的测定', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/6e/c22510a452718/page.htm',
      instruments: ['光杠杆杨氏模量仪', '尺读望远镜 (视距常数100)', '钢丝与 0.32kg 砝码组'],
      summary: '望远镜倒像标尺视距法测 D，增减砝码逐差法测定金属丝杨氏弹性模量 E 与合成不确定度。'
    },
    {
      id: 'shear-modulus', code: 'MC-09', category: 'mechanics',
      title: '切变模量的测量', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/70/c22510a452720/page.htm',
      instruments: ['FD-CT-II 切变模量实验仪', '霍尔开关与数字计时仪', '水平/垂直金属圆环'],
      summary: '利用霍尔开关精确测定空挂与水平/垂直金属环扭转周期 T₀/T₁，计算细钢丝切变模量 G。'
    },
    {
      id: 'surface-tension', code: 'MC-10', category: 'mechanics',
      title: '液体表面张力系数的测定', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/6d/c22510a452717/page.htm',
      instruments: ['FD-NST-I 表面张力测定仪', '硅压阻力敏传感器', '铝质吊环与 0.5g 砝码组'],
      summary: '逐差法标定硅压阻传感器灵敏度 k，拉脱液膜测峰值与拉断电压差 ΔU 计算纯水表面张力系数 α。'
    },
    {
      id: 'viscosity', code: 'MC-11', category: 'mechanics',
      title: '用落球法测液体的黏度', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/6b/c22510a452715/page.htm',
      instruments: ['FD-VM-II 落球法黏度仪', '蓖麻油量筒', '双激光光电门计时仪', '小钢球与千分尺'],
      summary: '激光光电门测钢球匀速下落时间，结合雷诺数与管壁修正的斯托克斯公式求蓖麻油动力黏度 η。'
    },

    // ---------- 四、热学实验 (5) ----------
    {
      id: 'thermal-cond', code: 'TH-01', category: 'thermal',
      title: '不良导体导热系数的测定', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/0b/0f/c22510a461583/page.htm',
      instruments: ['FD-TC-B 导热系数测定仪', '发热盘 A / 橡胶盘 B / 黄铜盘 P', '持续散热电风扇'],
      summary: '稳态平板法测 θ₁/θ₂，撤去发热盘记录黄铜盘自然冷却速率 Δθ/Δt，计算橡胶不良导体导热系数 λ。'
    },
    {
      id: 'linear-expansion', code: 'TH-02', category: 'thermal',
      title: '金属线胀系数的测量', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/0b/0e/c22510a461582/page.htm',
      instruments: ['控温式固体线胀系数测定仪', '光杠杆与尺读望远镜', '铜/铁/铝金属管'],
      summary: '光杠杆放大法观测金属管 24~120°C 微小热伸长，逐差法计算线胀系数 α 及不确定度 U_α。'
    },
    {
      id: 'gamma-air', code: 'TH-03', category: 'thermal',
      title: '空气比热容比的测量', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/78/c22510a452728/page.htm',
      instruments: ['FD-NCD-II 比热容比测定仪', 'PT14 压力 / AD590 温度传感器', '大玻璃贮气瓶'],
      summary: '完成充气→平衡→绝热骤放→等容回温五态循环，按 γ=ln(p₁/p₀)/ln(p₁/p₂) 测空气比热容比。'
    },
    {
      id: 'thermistor', code: 'TH-04', category: 'thermal',
      title: '热敏电阻', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/73/c22510a452723/page.htm',
      instruments: ['非平衡惠斯通电桥 (3×ZX21a)', 'NTC 热敏电阻与水浴', '数字微安表与替代电阻箱'],
      summary: '70→25°C 降温定标非平衡电桥电流并替代法测 R_T，拟合 lnR_T–1/T 求材料常数 B 并实测室温/体温。'
    },
    {
      id: 'cooling-cp', code: 'TH-05', category: 'thermal',
      title: '冷却法测量金属的比热容', status: 'ready',
      sourceUrl: 'https://phylab.suda.edu.cn/e8/6a/c22510a452714/page.htm',
      instruments: ['DH4603 冷却法比热容仪', '升降电加热套与防风筒', '铜-康铜热电偶', 'Cu/Fe/Al 样品'],
      summary: '以标准铜为基准，在防风自然冷却下测 102→98°C 冷却窗口时间 Δt，依据牛顿冷却定律测铁/铝比热容。'
    }
  ];

  // Dynamic Plugin & Report Handbook Registries for all 36 Experiments
  const pluginMap = new Map();
  const handbookMap = new Map();

  // Subtle Web Audio tactile switch & knob click synthesizer
  let audioCtx = null;
  let soundEnabled = true;

  function playClick(type) {
    if (!soundEnabled) return;
    try {
      if (!audioCtx) {
        const Ctx = global.AudioContext || global.webkitAudioContext;
        if (!Ctx) return;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (type === 'toggle') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(160, now + 0.035);
        gain.gain.setValueAtTime(0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
        osc.start(now); osc.stop(now + 0.045);
      } else if (type === 'detent') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(920, now);
        osc.frequency.exponentialRampToValueAtTime(340, now + 0.018);
        gain.gain.setValueAtTime(0.04, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
        osc.start(now); osc.stop(now + 0.025);
      } else if (type === 'success') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(660, now);
        osc.frequency.setValueAtTime(880, now + 0.07);
        gain.gain.setValueAtTime(0.055, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.start(now); osc.stop(now + 0.19);
      } else {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(720, now);
        osc.frequency.exponentialRampToValueAtTime(280, now + 0.024);
        gain.gain.setValueAtTime(0.045, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
        osc.start(now); osc.stop(now + 0.03);
      }
    } catch (_) {}
  }

  let tooltipEl = null;
  function initTooltip() {
    tooltipEl = document.getElementById('lab-tooltip');
    if (!tooltipEl) return;
    document.addEventListener('pointerover', (e) => {
      const target = e.target.closest('[data-tip]');
      if (!target) return;
      showTooltip(target, e);
    });
    document.addEventListener('pointermove', (e) => {
      if (tooltipEl && tooltipEl.classList.contains('visible')) positionTooltip(e);
    });
    document.addEventListener('pointerout', (e) => {
      const target = e.target.closest('[data-tip]');
      if (target && !target.contains(e.relatedTarget)) hideTooltip();
    });
  }

  function showTooltip(el, e) {
    if (!tooltipEl) return;
    const title = el.getAttribute('data-tip-title') || '';
    const tip = el.getAttribute('data-tip') || '';
    const val = el.getAttribute('data-tip-val') || '';
    tooltipEl.innerHTML =
      (title ? `<div class="tt-title">${title}</div>` : '') +
      (tip ? `<div>${tip}</div>` : '') +
      (val ? `<div class="tt-val">${val}</div>` : '');
    tooltipEl.classList.add('visible');
    if (e) positionTooltip(e);
  }

  function positionTooltip(e) {
    if (!tooltipEl) return;
    const pad = 14;
    let x = e.clientX + pad;
    let y = e.clientY + pad;
    const rect = tooltipEl.getBoundingClientRect();
    if (x + rect.width > window.innerWidth - 10) x = e.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 10) y = e.clientY - rect.height - pad;
    tooltipEl.style.left = `${Math.max(8, x)}px`;
    tooltipEl.style.top = `${Math.max(8, y)}px`;
  }

  function hideTooltip() {
    if (tooltipEl) tooltipEl.classList.remove('visible');
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('lab-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  global.SudaLab = {
    registry: {
      school: '物理国家级实验教学示范中心（苏州大学）',
      categories: CATEGORIES,
      experiments: EXPERIMENTS
    },
    registerPlugin(id, pluginFactory) {
      pluginMap.set(id, pluginFactory);
    },
    getPlugin(id) {
      return pluginMap.get(id) || null;
    },
    registerHandbook(id, data) {
      handbookMap.set(id, data);
    },
    getHandbook(id) {
      return handbookMap.get(id) || null;
    },
    getExperimentMeta(id) {
      return EXPERIMENTS.find((e) => e.id === id) || null;
    },
    playClick,
    setSoundEnabled(flag) { soundEnabled = !!flag; },
    isSoundEnabled() { return soundEnabled; },
    initTooltip,
    showToast
  };
})(window);
