# Python Kernel (Hcanvas extension)

A persistent Python kernel implementing the Hcanvas Kernel Protocol (HKP) over
the sidecar transport. Cells share globals inside one kernel session; stdout,
stderr, display MIME bundles, structured tracebacks and matplotlib PNG figures
are supported.

## Requirements

- Python 3.10+ on PATH (or the interpreter used by the sidecar command).
- `matplotlib` only for chart outputs; text/error cells work without it.

## Usage

1. Copy the folder into `<workspace>/extensions/python-kernel`.
2. Trust the extension (process sidecar/kernel capability).
3. Canvas: **Cell: Insert code cell** → Run. Notebook: open a `.hnb.md` file
   with an executable `python exec` fence and press Shift+Enter / Run.

Notebook current variables are injected by name before each run. Edit initial
values in **Variables**, then click **Initialize** or use **Run all** to apply them;
other run commands never auto-initialize. Use `hc_get("name", default)` to read
explicitly and `hc_set("name", value)` to publish a JSON-compatible current value
without changing its initial value. The last expression in a cell is also shown
as an execution result, as in a conventional notebook.

The kernel implements `kernel/complete` and `kernel/inspect`, providing real
completion and documentation tooltips. Captured figures are closed after their
PNG is emitted. Formula popovers can also generate optional SymPy code; SymPy
is required only when those generated cells are run.

### Video outputs

Use `display_video(path)` (or `hc_display_video(path)`) to show a local MP4,
WebM or Ogg file directly in the cell output:

```python
import subprocess
subprocess.run(["manim", "-ql", "scene.py", "Demo"], check=True)
display_video("media/videos/scene/480p15/Demo.mp4")
```

Relative paths resolve against the kernel process working directory; absolute
paths also work. A Manim scene rendered in-process can pass
`scene.renderer.file_writer.movie_file_path`. Videos are embedded as base64 and
then persisted as workspace assets, so they survive reloads and appear in HTML
export. The inline limit is 12 MB per video; render a shorter or lower-resolution
clip for larger files.

## Files

- `manifest.json` — kernel + sidecar declarations.
- `sidecar/hcanvas_python_kernel.py` — HKP implementation and display helpers.
