# Cache Replacement Lab | 缓存替换与 RTL 验证

本项目在单级只读缓存模型中比较五种替换与填充策略，分析顺序扫描对热点数据的影响。SystemVerilog 模块实现了 Guard 策略中的连续访问检测器。

## 在线重用预测实验

[实验设计与结果](REUSE.md) · [在线感知机与计数器模型](reuse.cjs) · [原始记录](reuse.csv)

运行 `node reuse.cjs` 比较六种策略。该实验独立于下方五策略基线和 Guard RTL 测试。

## 快速复现
在项目目录运行以下命令。Node.js 24 首次运行从 NIST 下载矩阵并校验 SHA-256。RTL 测试独立运行，需要 Icarus Verilog。
~~~sh
node run.cjs
iverilog -g2012 -o test.vvp guard_detector.sv tb.sv
vvp test.vvp
~~~
软件内置断言并生成 results.csv。硬件测试成功显示 PASS guard_detector，可用 GTKWave 打开 guard.vcd。若编译器返回非零，请检查编译日志，不要依赖旧的仿真文件。

## 未命中率对比
128 KiB、8 路缓存的未命中率（%），Mixed 取五个种子的均值。

|负载|LRU|SRRIP|Insert|Bypass|Guard|
|---|---:|---:|---:|---:|---:|
|Mixed|72.84|64.11|49.80|50.00|49.80|
|Loop|0|0|0|99.61|0|
|RepeatedScan|100|100|97.27|99.99|97.27|
|SpMV|6.76|6.79|6.90|66.65|6.79|

Bypass 把循环中的连续访问当成一次性数据，几乎每次都要重新取数。Insert 保留填充机会，Guard 再利用同行重复访问清零计数器，避免在 SpMV 上过早降低优先级。这里的结果不能推断真实 CPU 加速比，也未证明算法新颖性。

## Guard 检测器的 RTL 实现
32 位字节地址去掉 6 位行内偏移后剩 26 位。8 个加载点各有 26 位行号、3 位饱和计数和 1 位有效标志，共 240 位逻辑状态。每拍最多接收一次访问，同步复位。输入 0、1、2、3、4 时，第五次访问的上升沿前 low_priority 为 1。仅在缺失填充时使用此信号，命中依然更新检测器。模块没有实现标签阵列、数据阵列或完整替换控制器。

`tb.sv` 检查连续访问达到阈值时的输出、不同加载点的状态隔离、无效周期、计数饱和、同行重复访问、地址跳变、地址回绕和同步复位。

## 方法
单级只读缓存，64 B 行，8 路组相联，按行号取模。每条序列完整预热一次，再重放一次计数，独立初始化。无预取、时序、写回或一致性。SRRIP 命中置 0，填充置 2，最大值 3，平局取首路。
每个模拟加载点记录上一行及饱和计数器。连续四次跨到下一行后，Insert 将新行置 3，Bypass 直接跳过填充。Guard 在 Insert 基础上遇到同行重复读取就清零计数。加载点是理想化编号，真实硬件还需处理指令地址冲突。

## 访存序列
Mixed 为一半随机热点（容量的 75%）和一半连续扫描交错，5 个种子。Loop 循环访问半容量，RepeatedScan 重放 32 倍容量扫描，预热留下的行可能命中。SpMV 按对称展开后的 CSR 顺序模拟 double 值、32 位列索引和 double 输入向量读取，省略行指针与输出。三组容量均随容量调整合成负载，矩阵保持固定。
128 KiB Mixed 的 Guard 平均未命中率 49.805%，SRRIP 64.110%。SpMV 两者均为 6.790%。Guard 根据首轮结果设计，属于探索性实验。实验未覆盖真实程序轨迹，也未评估检测器的面积和时序开销。

## 来源
- https://github.com/ChampSim/ChampSim/tree/5f0be14a12f81baec35583dd4721afa654e93981/replacement/srrip （参考逻辑，独立 JS 实现）
- https://www.inf.ufpr.br/aldri/ci212/artigos/ISCA2010/isca2010-rrip.pdf
- https://course.ece.cmu.edu/~ece742/f12/lib/exe/fetch.php?media=qureshi07-dip.pdf
- https://math.nist.gov/pub/MatrixMarket2/Harwell-Boeing/bcsstruc2/bcsstk18.mtx.gz

