import { expect, it } from 'vitest'
import { type Component, type DesignerModel, ROOT, buildModel } from './model.ts'
import { designerStatements } from './statements.ts'
import { evaluate } from './values.ts'

/**
 * The model of an InitializeComponent with this body.
 *
 * @param body the statements
 * @returns the model
 */
function model(body: string): DesignerModel {
  const source = `partial class X {\n  private void InitializeComponent()\n  {\n${body}\n  }\n}\n`

  return buildModel(designerStatements(source) ?? [], 'X.Designer.cs')
}

/**
 * A component of a model.
 *
 * @param built the model
 * @param name its name
 * @returns the component
 */
function component(built: DesignerModel, name: string): Component {
  const found = built.components.get(name)
  if (found === undefined) {
    throw new Error(`no ${name}`)
  }

  return found
}

/**
 * The value of a component's designer property.
 *
 * @param found the component
 * @param name the property
 * @returns its value
 */
function prop(found: Component, name: string): unknown {
  const expr = found.props.get(name)

  return expr === undefined ? undefined : evaluate(expr, key => `<${key}>`)
}

it('creates components and reads their properties', () => {
  const built = model(`
    System.ComponentModel.ComponentResourceManager resources = new System.ComponentModel.ComponentResourceManager(typeof(X));
    this.label1 = new System.Windows.Forms.Label();
    this.label1.Text = "Hello";
    this.label1.Font.Bold = true;
    this.label1.Dock = System.Windows.Forms.DockStyle.Fill;
    this.label1.Location = new System.Drawing.Point(3, 4);
    this.Name = "X";`)

  expect(built.warnings).toEqual([])
  expect(component(built, 'label1').type).toBe('System.Windows.Forms.Label')
  expect(prop(component(built, 'label1'), 'Text')).toBe('Hello')
  expect(prop(component(built, 'label1'), 'Font.Bold')).toBe(true)
  expect(prop(component(built, 'label1'), 'Dock')).toBe('Fill')
  expect(prop(component(built, 'label1'), 'Location')).toEqual([3, 4])
  expect(prop(component(built, ROOT), 'Name')).toBe('X')
})

it('reads decimals and verbatim strings', () => {
  const built = model(`
    this.num = new System.Windows.Forms.NumericUpDown();
    this.num.Maximum = new decimal(new int[] {
    1000,
    0,
    0,
    0});
    this.num.Minimum = new decimal(new int[] { 100, 0, 0, -2147483648});
    this.num.Increment = new decimal(new int[] { 5, 0, 0, 131072});
    this.num.Text = @"C:\\x ""y""";`)

  expect(prop(component(built, 'num'), 'Maximum')).toBe(1000)
  expect(prop(component(built, 'num'), 'Minimum')).toBe(-100)
  expect(prop(component(built, 'num'), 'Increment')).toBe(0.05)
  expect(prop(component(built, 'num'), 'Text')).toBe('C:\\x "y"')
})

it('adds controls to parents, with TableLayoutPanel cells and spans', () => {
  const built = model(`
    this.table = new System.Windows.Forms.TableLayoutPanel();
    this.a = new System.Windows.Forms.Label();
    this.b = new System.Windows.Forms.Label();
    this.split = new System.Windows.Forms.SplitContainer();
    this.table.Controls.Add(this.a, 1, 2);
    this.table.SetColumnSpan(this.a, 2);
    this.split.Panel1.Controls.Add(this.b);
    this.Controls.Add(this.table);
    this.Controls.Add(this.split);`)

  expect(built.warnings).toEqual([])
  expect(component(built, 'a')).toMatchObject({ parent: 'table', cell: { col: 1, row: 2, colSpan: 2 }, slot: null })
  expect(component(built, 'b')).toMatchObject({ parent: 'split', slot: 'Panel1' })
  expect(component(built, 'table').parent).toBe(ROOT)
})

it('records resources, tooltips, items and event handlers', () => {
  const built = model(`
    this.combo = new System.Windows.Forms.ComboBox();
    this.toolTip1 = new System.Windows.Forms.ToolTip(this.components);
    resources.ApplyResources(this.combo, "combo");
    resources.ApplyResources(this, "$this");
    this.toolTip1.SetToolTip(this.combo, resources.GetString("combo.ToolTip"));
    this.combo.Items.AddRange(new object[] {
    resources.GetString("combo.Items"),
    resources.GetString("combo.Items1"),
    "literal"});
    this.combo.SelectedIndexChanged += new System.EventHandler(this.combo_SelectedIndexChanged);
    this.Load += new System.EventHandler(this.X_Load);`)

  const combo = component(built, 'combo')
  expect(built.warnings).toEqual([])
  expect(combo.resourceKey).toBe('combo')
  expect(component(built, ROOT).resourceKey).toBe(ROOT)
  expect(combo.tooltip === null ? null : evaluate(combo.tooltip, key => `<${key}>`)).toBe('<combo.ToolTip>')
  expect(combo.items.map(item => evaluate(item, key => `<${key}>`))).toEqual(['<combo.Items>', '<combo.Items1>', 'literal'])
  expect([...combo.events]).toEqual([['SelectedIndexChanged', 'combo_SelectedIndexChanged']])
  expect([...component(built, ROOT).events]).toEqual([['Load', 'X_Load']])
})

it('ignores layout calls, layout collections and locals', () => {
  const built = model(`
    System.Windows.Forms.DataGridViewCellStyle style1 = new System.Windows.Forms.DataGridViewCellStyle();
    this.grid = new System.Windows.Forms.DataGridView();
    this.col1 = new System.Windows.Forms.DataGridViewTextBoxColumn();
    style1.BackColor = System.Drawing.Color.Black;
    this.grid.SuspendLayout();
    ((System.ComponentModel.ISupportInitialize)(this.grid)).BeginInit();
    this.grid.Columns.AddRange(new System.Windows.Forms.DataGridViewColumn[] {
    this.col1});
    this.grid.RowStyles.Add(new System.Windows.Forms.RowStyle(System.Windows.Forms.SizeType.Percent, 50F));
    this.grid.Anchor = ((System.Windows.Forms.AnchorStyles)((System.Windows.Forms.AnchorStyles.Top
    | System.Windows.Forms.AnchorStyles.Left)));
    this.grid.BackgroundImage = global::MissionPlanner.Properties.Resources.frames_plus;
    ((System.ComponentModel.ISupportInitialize)(this.grid)).EndInit();
    this.grid.ResumeLayout(false);`)

  expect(built.warnings).toEqual([])
  expect(component(built, 'col1').parent).toBe('grid')
  expect(prop(component(built, 'grid'), 'BackgroundImage')).toBe('frames_plus')
})

it('reports an unrecognised statement and an unparsable one with their lines, and goes on', () => {
  const built = model(`
    this.a = new System.Windows.Forms.Label();
    this.a.Frobnicate(this.b);
    this.a.Text = x ? "y" : "z";
    this.a.Name = "a";`)

  expect(built.warnings.map(({ kind, line }) => [kind, line])).toEqual([['unrecognised-statement', 6], ['unparsed', 7]])
  expect(built.warnings[0]?.message).toBe('this.a.Frobnicate(this.b);')
  expect(prop(component(built, 'a'), 'Name')).toBe('a')
})

it('reads a bare field as one on this', () => {
  const built = model(`
    this.groupBox = new System.Windows.Forms.GroupBox();
    groupBox.Enabled = false;`)

  expect(built.warnings).toEqual([])
  expect(prop(component(built, 'groupBox'), 'Enabled')).toBe(false)
})
