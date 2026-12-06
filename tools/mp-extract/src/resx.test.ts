import { expect, it } from 'vitest'
import { entryValue, layoutCells, readResx } from './resx.ts'

const RESX = `<?xml version="1.0" encoding="utf-8"?>
<root>
  <!-- An example in the header: <data name="Name1"><value>this is my long string</value></data> -->
  <data name="label1.Text" xml:space="preserve">
    <value>Max &amp; Min  </value>
  </data>
  <data name="label1.Visible" type="System.Boolean, mscorlib">
    <value>False</value>
  </data>
  <data name="label1.TabIndex" type="System.Int32, mscorlib">
    <value> 7 </value>
  </data>
  <data name="label1.Location" type="System.Drawing.Point, System.Drawing">
    <value>19, 4</value>
  </data>
  <data name="&gt;&gt;label1.Parent" xml:space="preserve">
    <value>$this</value>
  </data>
  <data name="empty" xml:space="preserve"><value /></data>
  <data name="pictureBox1.Image" type="System.Drawing.Bitmap, System.Drawing"
        mimetype="application/x-microsoft.net.object.bytearray.base64">
    <value>iVBORw0KGgo=</value>
  </data>
  <data name="table.LayoutSettings" type="System.Windows.Forms.TableLayoutSettings, System.Windows.Forms">
    <value>&lt;?xml version="1.0" encoding="utf-16"?&gt;&lt;TableLayoutSettings&gt;&lt;Controls&gt;
&lt;Control Name="a" Row="2" RowSpan="1" Column="1" ColumnSpan="3" /&gt;&lt;/Controls&gt;&lt;/TableLayoutSettings&gt;</value>
  </data>
</root>`

it('reads the data entries, decoded, without the header comment and binary entries', () => {
  const entries = readResx(RESX)

  expect([...entries.keys()]).toEqual([
    'label1.Text', 'label1.Visible', 'label1.TabIndex', 'label1.Location', '>>label1.Parent', 'empty', 'table.LayoutSettings',
  ])
  expect(entries.get('label1.Text')).toEqual({ value: 'Max & Min  ', type: null })
  expect(entries.get('empty')?.value).toBe('')
})

it('types the values', () => {
  const entries = readResx(RESX)
  const value = (name: string): unknown => {
    const entry = entries.get(name)

    return entry === undefined ? undefined : entryValue(entry)
  }

  expect(value('label1.Visible')).toBe(false)
  expect(value('label1.TabIndex')).toBe(7)
  expect(value('label1.Location')).toEqual([19, 4])
  expect(value('label1.Text')).toBe('Max & Min  ')
})

it('reads the cells of a TableLayoutPanel\'s LayoutSettings', () => {
  const settings = readResx(RESX).get('table.LayoutSettings')?.value ?? ''

  expect([...layoutCells(settings)]).toEqual([['a', { col: 1, row: 2, colSpan: 3, rowSpan: 1 }]])
})
