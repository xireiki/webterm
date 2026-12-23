# webterm 项目规范

## 界面控件

- 不使用复选框。布尔选项统一使用拨动开关，通过 `src/ui/form.ts` 的 `switchField(label, checked, disabled?)` 创建，样式为 `.fm-switch`（原生 checkbox 加 `role="switch"`），不要裸写 checkbox。
- 不使用下拉菜单（`<select>`）。少量离散选项统一使用分段控制器，通过 `src/ui/form.ts` 的 `segmentedField(label, options, index)` 创建，样式为 `.fm-segmented`（原生 radio 组加滑动指示块与阻尼过渡）。
- 连续数值使用滑块，通过 `src/ui/form.ts` 的 `sliderField` 创建，样式为 `.fm-slider`；滑块进度统一通过 `rangeProgress(input, ratio)` 设置 `--range-progress` 和 `--slider-progress`，不要按面板重复定义 range 样式。
- 表单标签文字统一在左侧左对齐，数值等附加文字也放在左侧标签内；右侧只放控件，不显示文字，所有控件右对齐。
- 禁用状态只让控件本身变灰（如降低透明度或灰度滤镜），标签文字颜色不能变灰。
- 表单控件优先复用 `src/ui/form.ts` 中的 `textField`、`textAreaField`、`switchField`、`segmentedField`、`sliderField` 以及 `src/style.css` 中的现有样式类。
- 对话框顶部的说明文字统一通过 `createDialogHeader(title, hint)` 的 `hint` 参数放在标题栏内标题下方，不要放在正文顶部。

## 目录与职责

- `src/domain/`：纯领域逻辑，不依赖服务和界面。
- `src/services/`：基础设施，不依赖界面。
- `src/ui/`：界面层，不直接调用底层内核或存储实现。
- `src/main.ts`：只做服务与界面组装。

## 修改与验证

- 以最小改动完成功能，不顺手重构或引入无关依赖。
- 修改后运行 `pnpm typecheck`、`pnpm test`、`pnpm build`。
