import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { type ControlSpec, type ScreenSpec, screenSpec } from './spec.ts'

/**
 * Reads a fixture.
 *
 * @param name its file name
 * @returns its text
 */
function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8')
}

/**
 * The spec of a screen from inline sources.
 *
 * @param body InitializeComponent's statements
 * @param resx the .resx's data elements
 * @param code the code-behind
 * @returns the spec
 */
function spec(body: string, resx = '', code: string | null = null): ScreenSpec {
  return screenSpec({
    path: 'GCSViews/X',
    commit: 'abc',
    schema: '../schema.json',
    designer: `class X { void InitializeComponent() {\n${body}\n} }`,
    resx: `<root>${resx}</root>`,
    code,
  })
}

/**
 * The names of controls, depth first.
 *
 * @param controls the controls
 * @returns the names
 */
function names(controls: readonly ControlSpec[]): string[] {
  return controls.flatMap(control => [control.name, ...names(control.children ?? [])])
}

it('orders controls by cell, then TabIndex, then location', () => {
  const result = spec(`
    this.table = new T(); this.a = new Label(); this.b = new Label(); this.c = new Label();
    this.p = new Label(); this.q = new Label(); this.r = new Label(); this.s = new Label();
    this.table.Controls.Add(this.a, 1, 0);
    this.table.Controls.Add(this.b, 0, 1);
    this.table.Controls.Add(this.c, 0, 0);
    this.p.TabIndex = 2; this.q.TabIndex = 1;
    this.r.Location = new System.Drawing.Point(5, 40); this.s.Location = new System.Drawing.Point(50, 10);
    this.Controls.Add(this.r); this.Controls.Add(this.p); this.Controls.Add(this.s);
    this.Controls.Add(this.q); this.Controls.Add(this.table);`)

  expect(names(result.controls)).toEqual(['q', 'p', 's', 'r', 'table', 'c', 'a', 'b'])
})

const COMBO_RESX = `
  <data name="combo.Text"><value>Pick</value></data>
  <data name="combo.ToolTip"><value>Pick one</value></data>
  <data name="combo.Items"><value>One</value></data>
  <data name="combo.Items1"><value>Two</value></data>
  <data name="combo.Dock" type="System.Windows.Forms.DockStyle, System.Windows.Forms"><value>Fill</value></data>
  <data name="combo.Visible" type="System.Boolean, mscorlib"><value>False</value></data>
  <data name="combo.Size" type="System.Drawing.Size, System.Drawing"><value>10, 20</value></data>
  <data name="$this.Text"><value>Screen</value></data>`

it('takes texts, tooltips, items, cells and the title from the resources, and drops layout noise', () => {
  const result = spec(`
    this.combo = new System.Windows.Forms.ComboBox();
    this.tip = new System.Windows.Forms.ToolTip(this.components);
    resources.ApplyResources(this.combo, "combo");
    this.combo.Items.AddRange(new object[] { resources.GetString("combo.Items"), resources.GetString("combo.Items1") });
    this.tip.SetToolTip(this.combo, resources.GetString("combo.ToolTip"));
    this.combo.Click += new System.EventHandler(this.combo_Click);
    this.Controls.Add(this.combo);
    resources.ApplyResources(this, "$this");`, COMBO_RESX)

  expect(result.title).toBe('Screen')
  expect(result.controls).toEqual([{
    name: 'combo',
    type: 'ComboBox',
    text: 'Pick',
    tooltip: 'Pick one',
    items: ['One', 'Two'],
    events: { click: 'combo_Click' },
    dock: 'Fill',
    visible: false,
  }])
  expect(result.components).toEqual([{ name: 'tip', type: 'ToolTip' }])
  expect(result.warnings).toEqual([])
})

it('warns about a missing resource and a setup call on something that is not a control', () => {
  const result = spec(`
    this.a = new Label();
    this.a.Text = resources.GetString("a.Missing");
    this.Controls.Add(this.a);`, '', 'local.setup(1, 0, "X", p);')

  expect(result.warnings.map(warning => [warning.kind, warning.file])).toEqual([
    ['missing-resource', 'X.Designer.cs'], ['setup-unknown-control', 'X.cs'],
  ])
})

/**
 * The spec of the ConfigAC_Fence fixture.
 *
 * @returns the spec
 */
function fence(): ScreenSpec {
  return screenSpec({
    path: 'GCSViews/ConfigurationView/ConfigAC_Fence',
    commit: 'adbcb309d049e414687c1c1748abe9a8ca305220',
    schema: '../schema.json',
    designer: fixture('ConfigAC_Fence.Designer.cs'),
    resx: fixture('ConfigAC_Fence.resx'),
    code: fixture('ConfigAC_Fence.cs'),
  })
}

/**
 * The controls of the fence's table.
 *
 * @param screen the spec
 * @returns the table's children
 */
function tableOf(screen: ScreenSpec): ControlSpec[] {
  const table = screen.controls.find(control => control.type === 'TableLayoutPanel')

  return table?.children ?? []
}

/**
 * A row of the table as the test sees it: cell, the label's text or the parameters, and the range.
 *
 * @param control the control
 * @returns the row
 */
function row(control: ControlSpec): unknown[] {
  return [control.cell?.row, control.cell?.col, control.text ?? control.params, control.range]
}

it('extracts ConfigAC_Fence: its parameters, ranges and labels, in table order', () => {
  const result = fence()

  expect(result.warnings).toEqual([])
  expect(result.controls.map(control => control.name)).toEqual(['lineSeparator2', 'label1gftitle', 'tableLayoutPanel1'])
  expect(tableOf(result).map(row)).toEqual([
    [0, 0, 'Enable', undefined],
    [0, 1, 'Enable', undefined],
    [1, 0, 'Type', undefined],
    [1, 1, ['FENCE_TYPE'], undefined],
    [2, 0, 'Action', undefined],
    [2, 1, ['FENCE_ACTION'], undefined],
    [3, 0, 'Max Alt', undefined],
    [3, 1, ['FENCE_ALT_MAX'], { min: 10, max: 1000, increment: 1 }],
    [4, 0, 'Min Alt', undefined],
    [4, 1, ['FENCE_ALT_MIN'], { min: -100, max: 100, increment: 1 }],
    [5, 0, 'Max Radius', undefined],
    [5, 1, ['FENCE_RADIUS'], { min: 30, max: 65_536, increment: 1 }],
    [6, 0, 'RTL Altitude', undefined],
    [6, 1, ['RTL_ALT_M', 'RTL_ALT'], { min: 1, max: 500, increment: 1 }],
  ])
})

it('keeps a check box\'s values and each alternative setup call of ConfigAC_Fence', () => {
  const table = tableOf(fence())

  expect(table[1]).toMatchObject({ type: 'MavlinkCheckBox', params: ['FENCE_ENABLE'], values: { on: 1, off: 0 } })
  expect(table.at(-1)?.setup?.map(call => call.params)).toEqual([['RTL_ALT_M'], ['RTL_ALT']])
})
