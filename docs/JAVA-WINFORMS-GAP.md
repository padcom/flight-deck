# Java + NetBeans: bridging the WinForms gap

Date: 2026-12-06. A follow-up to the Java section of `ESTIMATE.md`: how the ~150 WinForms screens and the custom
controls would get to Swing on the NetBeans Platform. The figures were counted in `ardupilot/MissionPlanner` at
`adbcb309d`, first-party code only (vendored WinForms libraries excluded).

## The gap, measured

| What | Count |
|---|---|
| Files that use WinForms | 521 |
| Designer files (`InitializeComponent`) | 207 |
| `resources.ApplyResources(...)` calls (layout and text in `.resx`, not in the Designer file) | 3,078 |
| `new System.EventHandler` in Designer files | 1,365 |
| Absolute `Location = new Point(...)` | 840 |
| `Anchor` / `Dock` | 107 / 106 |
| `TableLayoutPanel` / `FlowLayoutPanel` | 33 / 18 |
| `CustomMessageBox.Show` / `InputBox.Show` / `ShowDialog` | 898 / 163 / 166 |
| `MainV2.comPort` / `Settings.Instance` / `ThemeManager.*` | 3,517 / 914 / 218 |
| Data binding (`DataBindings`, `BindingSource`) | 439, mostly to `CurrentState` (`currentStateBindingSource`, `bindingSourceHud`) |
| `Invoke`/`BeginInvoke` / `InvokeRequired` | 60 / 17 |
| `OnPaint` overrides and `Paint +=` / GDI+ draw calls | 55 / 267 |
| GMap.NET types (`PointLatLng`, `GMapOverlay`, `GMapMarker`, `GMapRoute`, `GMapPolygon`) | 675 / 170 / 169 / 121 / 114 |
| ZedGraph | 14 files (log browser, graphs) |

Most-used controls in the Designer files:

| Control | Count |
|---|---|
| `Label` | 1,227 |
| `MyButton` (MP's own) | 413 |
| `MavlinkNumericUpDown` (MP's own) | 253 |
| `CheckBox` | 188 |
| `TextBox` | 178 |
| `ToolStripMenuItem` | 176 |
| `GroupBox` | 169 |
| `ComboBox` | 168 |
| `NumericUpDown` | 165 |
| `DataGridView` columns | 93 |
| `MavlinkComboBox` | 56 |
| `Panel` | 48 |
| `MavlinkCheckBox` | 48 |
| `RadioButton` | 41 |
| `HorizontalProgressBar` | 38 |
| `Timer` | 36 |
| `TableLayoutPanel` | 33 |
| `TabPage` | 29 |
| `PictureBox` | 29 |

The surface is narrow: about 25 standard controls and about 40 of MP's own.

## The principle: emulate where the fan-out is high, translate everywhere else

No off-the-shelf "WinForms for Java" exists, and writing one would be a project of its own. What works:

- **Emulate MP's own APIs that are called hundreds of times** (`CustomMessageBox`, `InputBox`, `ThemeManager`, `Settings`,
  the GMap overlay API, the used ZedGraph subset, MP's custom controls). Keep their names and signatures in Java, so
  thousands of call sites translate one to one.
- **Translate standard WinForms controls directly to Swing**, with a converter for the Designer files and a mapping table
  for the code-behind. Don't build a `System.Windows.Forms` look-alike for `Label` or `TextBox`. The mapping is simple
  and a shim would only add a layer to debug.
- **Don't redesign during the port.** `MainV2.comPort` stays a static accessor at first, and so does `Settings.Instance`.
  NetBeans idioms (`Lookup`, `TopComponent`, `Actions`) come in after the screens work, one at a time.

## The pieces

### 1. An inventory from Roslyn (≈1 pw)

A small Roslyn tool over the solution lists every WinForms and System.Drawing type and member the code really uses,
with counts and files. With `EnableWindowsTargeting=true` it runs on macOS or Linux too. The compat library and the
mapping table are then built against that list, not against guesses. The tool also re-runs in CI, to show when upstream
starts using something new.

### 2. A Designer converter (3–5 pw)

Input: the Designer file **and** its neutral `.resx`. MP's forms are localisable, so the positions, sizes and texts are
mostly in `.resx` (3,078 `ApplyResources` calls), not in the C#. Output: a Java class with the same field names and an
`initComponents()`, plus `.properties` bundles generated from every language's `.resx`.

Go through an intermediate JSON model of each form (`control tree + properties + events`). The model can be checked,
diffed, and fed to a screenshot harness (step 8). The converter handles:

| WinForms | Swing |
|---|---|
| `Label`, `TextBox` (multiline → `JTextArea`), `CheckBox`, `ComboBox`, `Button` | `JLabel`, `JTextField`, `JCheckBox`, `JComboBox`, `JButton` |
| `NumericUpDown` (383 `decimal` literals) | `JSpinner` with a `BigDecimal` model (keeps the exact limits and steps) |
| `RadioButton` | `JRadioButton` plus a **generated `ButtonGroup` per parent** (WinForms groups by container implicitly) |
| `GroupBox`, `Panel` | `JPanel` with `TitledBorder` / plain |
| `TabControl`/`TabPage`, `SplitContainer` | `JTabbedPane`, `JSplitPane` |
| `DataGridView` + columns | `JTable` (or `OutlineView`) with a generated `TableModel` and column renderers/editors |
| `MenuStrip`, `ToolStrip`, `ContextMenuStrip` | `JMenuBar`, `JToolBar`, `JPopupMenu` (NetBeans `Actions` later) |
| `TrackBar`, `ProgressBar`, `LinkLabel`, `PictureBox`, `ToolTip` | `JSlider`, `JProgressBar`, a hyperlink label, an image component, `setToolTipText` |
| `Timer` | `javax.swing.Timer`, which also fires on the UI thread: the same semantics |
| `&File` mnemonics, `TabIndex` | `setMnemonic`; a generated `FocusTraversalPolicy` from `TabIndex` |
| `AutoScaleMode`/`AutoScaleDimensions` | One scale factor applied at layout time |

### 3. Layout managers that behave like WinForms (part of the compat library)

This is what makes the converted forms look right without re-laying out 207 of them by hand.

- **`AnchorLayout`**: absolute `Location`/`Size` plus `Anchor` and `Dock`, with WinForms' rules: dock order is reverse
  z-order, and anchored edges keep their distance when the parent resizes. A few hundred lines.
- **`TableLayout`**: `TableLayoutPanel` semantics (`RowStyle`/`ColumnStyle` absolute, percent, auto-size; spans). Write
  it, or map onto MigLayout constraints.
- **`FlowLayoutPanel`**: a wrap layout (`FlowLayout` doesn't wrap correctly inside scroll panes).

Layouts can move to MigLayout or GroupLayout later, form by form, when a screen gets redesigned.

### 4. The compat library, `mp-swing-compat` (4–6 pw, ~5–10 k lines)

| C# API (calls) | Java |
|---|---|
| `CustomMessageBox.Show` (898), `InputBox.Show` (163) | Same static methods and `DialogResult`, on NetBeans `DialogDisplayer`/`NotifyDescriptor`. A modal `JDialog` blocks its caller on the UI thread just as `ShowDialog` does |
| `ShowDialog` (166) | `Form` base on `JDialog`/`JFrame` with `showDialog()` returning a `DialogResult` |
| `Invoke`/`BeginInvoke`/`InvokeRequired` | `Ui.invoke`, `Ui.beginInvoke` (`invokeAndWait`/`invokeLater`), `Ui.isUiThread` |
| `EventHandler`, `EventArgs`, `MouseEventArgs`, `KeyEventArgs`, `FormClosingEventArgs` | Small Java classes. Handlers keep the `(Object sender, EventArgs e)` shape, so code-behind translates mechanically |
| `ThemeManager` (218) | FlatLaf themes; MP's `.mpsystheme` files converted to FlatLaf properties; `ThemeManager.apply` kept as a call |
| `ComponentResourceManager`, `L10N` | `ResourceBundle` lookup; RTL via `ComponentOrientation` |
| GDI+ drawing (`Graphics`, `Pen`, `Brush`, `GraphicsPath`, `Matrix`, `MeasureString`) | Helpers over `Graphics2D`, `Path2D`, `AffineTransform`, `FontMetrics`. **`DrawString` draws from the top-left, Java from the baseline**, so the helper does the offset. `Color.FromArgb(a, r, g, b)` puts alpha first; Java's `Color` puts it last |
| `System.Drawing` types | `Point`, `Rectangle`, `Font` as in AWT; `Size` → `Dimension`; `Bitmap` → `BufferedImage`. A mapping in the translator, not a facade |

The event-name map is used both by the Designer converter and in code-behind (`+=`):

| WinForms event | Swing listener |
|---|---|
| `Click` | `ActionListener` |
| `ValueChanged` | `ChangeListener` |
| `SelectedIndexChanged` | `ActionListener` / `ItemListener` |
| `TextChanged` | `DocumentListener` |
| `CheckedChanged` | `ItemListener` |
| `Mouse*` | `MouseListener` / `MouseMotionListener` |
| `Key*` | key bindings |
| `FormClosing` | `WindowListener`, or `TopComponent.canClose()` |

### 5. MP's own controls, ported by hand first (5–8 pw)

About 40 controls in `ExtLibs/Controls` and `Controls/`. They're ported as Java components **with the same names and
properties**, so converted Designer code targets them directly:

- `MyButton`, `MyLabel`, `ImageLabel`, `HorizontalProgressBar`, `VerticalProgressBar`, `LedBulb`, `MyTrackBar`,
  `RangeControl`.
- `MavlinkNumericUpDown`, `MavlinkComboBox`, `MavlinkCheckBox`, `MavlinkCheckBoxBitMask`: become one family of
  parameter-bound components with the same `setup(...)` calls.
- `QuickView`, `AGauge`, `HSI`, `WindDir`, `BackstageView` (the Setup/Config navigation), `MainSwitcher`,
  `ProgressReporterDialogue`.
- `HUD` (3.9 k lines): use the Java2D path first; OpenGL (LWJGL on an AWT canvas) only if profiling asks for it.

### 6. Adapters for the WinForms third-party libraries

| Library | Approach | pw |
|---|---|---|
| GMap.NET.WindowsForms (used in 209 files) | A GMap-shaped API (`GMapControl`, `GMapOverlay`, `GMapMarker`, `GMapRoute`, `GMapPolygon`, `PointLatLng`, `GMarkerGoogle`) over **JXMapViewer2**, with MP's tile providers and the cache. MP's `myGMAP` and marker classes then translate one to one | 4–6 |
| ZedGraph (14 files) | The used subset (`GraphPane`, `LineItem`, `PointPairList`, `RollingPointPairList`, axes) over **JFreeChart** | 2–3 |
| ObjectListView, BSE panels | `OutlineView` / `JXTreeTable`; drop BSE | 1–2 |
| OpenTK `GLControl` | LWJGL on an AWT canvas, for the 3D view | 1–2 |

### 7. Data binding

`CurrentState` is bound to labels, the HUD and Quick View through `BindingSource` (reflection, refreshed by MP's own
update loop). Don't bring a binding framework (Beans Binding is dead). Write a small binder: the converter turns each
`DataBindings.Add("Text", currentStateBindingSource, "alt")` into a registration, and **one UI timer** copies a
snapshot of `CurrentState` into the registered components at the display rate (only changed values). That's also
cheaper than per-property events at 50 Hz.

### 8. Verification

- **Screenshot diffs:** render each form from the WinForms build (on Windows, with fixed size, font and DPI) and from
  Swing, using the same JSON model; compare per form. That finds layout bugs in the converter early, and it's the
  acceptance check for "converted".
- **UI-thread checks:** WinForms throws on cross-thread access in debug builds. Swing silently misbehaves. Run tests
  and development builds with a checking `RepaintManager` that reports any UI access off the event dispatch thread.
- **UI tests:** NetBeans ships Jemmy (AssertJ-Swing also works), driven against SITL for the end-to-end tests.

### 9. NetBeans, gradually

1. A single-window shell where `MainV2`'s screen switching becomes `TopComponent`s in one mode.
2. Menus and toolbar to `@ActionRegistration` actions with key bindings.
3. `Settings` stays (it's backend code and reads MP's existing config, so users can bring theirs), with an Options
   panel on top.
4. `MainV2.comPort` moves into `Lookup` when multi-vehicle work needs it.
5. Plugins become NetBeans modules.

## Order of work

1. Inventory tool and mapping table.
2. Compat library with the layouts, event classes, dialogs and drawing helpers.
3. Designer converter, checked on a handful of simple Config panels by screenshot diff.
4. MP's controls, then the GMap and ZedGraph adapters.
5. Convert and translate the screens: Setup/Config panels first (many, simple, form-like), then Flight Data, then
   Flight Planner (most custom code).
6. NetBeans shell and actions; theming; translations; RTL.

## Pitfalls to plan for

- **Fonts and text metrics differ from GDI.** With absolute layouts that means clipped labels, worse in German or
  Russian. Bundle one font (e.g. Noto Sans) on all platforms, let labels size themselves where WinForms had `AutoSize`,
  and let the screenshot diff catch the rest.
- **Transparency tricks** (`PseudoOpacity`, `TransparentPanel`) don't exist in Swing. Use non-opaque components and
  custom painting.
- **`Control.Tag`, `Controls.Find`, reflection over control names**: keep `name` on each Swing component and provide
  `findByName`.
- **Nested modal dialogs** from background threads: route every one through `Ui.invoke`.
- **Mono-specific workarounds** (`MONO` checks) in MP's code: drop them, don't translate them.

## Effort

Within the Java estimate's section C (55–85 pw), the bridging work above is about **20–30 pw**: inventory 1, converter
3–5, compat library and layouts 4–6, custom controls 5–8, adapters 8–13, shell 3–4. The rest of section C is the
screens themselves, translated on top of it.
