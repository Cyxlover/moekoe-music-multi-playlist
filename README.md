# MoeKoe Music 多播放列表

为 Windows 上的 **MoeKoe Music 1.7.2** 提供五个独立的播放列表。每个账号可以重命名列表、整理歌曲、记住上次播放的歌曲，也可以从在线歌曲的原生右键菜单添加单曲。

- [安装、更新与使用说明](prototypes/version-adapter/README.md)
- [v1.0.0 版本说明](docs/planning/release-notes-v1.0.0.md)

当前修复涵盖两种播放栏资料缺失。承接原生队列时会保留已有的歌手和封面。在线点播遇到慢查询时可以先开播，资料返回后再补齐当前歌曲的缺失字段，并存入缓存供下次使用。
