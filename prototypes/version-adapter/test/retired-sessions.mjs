// #45 的独立入口：只跑 13 条 `retired: ` 历史真机场景，不进 `test:all`。
// 为什么需要这个文件：node 的 `--test-name-pattern` 只决定「跑不跑」，不解除用例里写死的
// `skip`（见 test/mv3-session.test.mjs 的 `retiredPending`）。这里先打开跳过开关，
// 再由 package.json 的 `test:retired` 用 `--test-name-pattern=^retired:` 过滤，
// 只让那 13 条真正执行；`test:all` 不经过这个文件，所以它的 skipped 仍是 13。
// 也不在 npm script 里写 `set X=1 &&` 这种 shell 语法：cmd 与 POSIX 的写法不同，
// 在脚本里设环境变量才两边都能跑。
process.env.MOEKOE_RETIRED_SESSIONS = '1';
await import('./mv3-session.test.mjs');
