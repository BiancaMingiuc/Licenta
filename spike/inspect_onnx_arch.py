"""Inspect an ONNX face model's convolution structure.

Why this exists: the thesis optimises DENSE convolution (blocked IM2COL +
GEMM + an 8x8 NEON micro-kernel). That optimisation pays off on standard
3x3/1x1 convolutions, where arithmetic dominates and a register block has
data to reuse. It pays off very little on DEPTHWISE-separable convolutions,
which are memory-bound: each output channel reads exactly one input channel,
so there is almost no reuse for a micro-kernel to exploit.

So before a model becomes a benchmark candidate, one question decides whether
it is eligible at all: are its convolutions dense or depthwise? The test is
the weight shape, not the model's name. A convolution weight is
[out_channels, in_channels / groups, kh, kw]; when the second dimension is 1,
it is depthwise however the file is labelled.

The graph is read with the `onnx` parser rather than through OpenCV's DNN
module. OpenCV 5 moved to a new graph engine whose `getLayer()` no longer
exposes per-layer weight blobs, so an OpenCV-based reader silently found zero
convolutions in a 34-layer network -- and a tool that reports a confident
verdict from zero data is worse than one that reports nothing. This reader
counts what it actually parsed and says INCONCLUSIVE when that is nothing.

Run:  python inspect_onnx_arch.py <model.onnx> [more.onnx ...]
"""

from __future__ import annotations

import sys
from collections import Counter
from pathlib import Path

import onnx


def conv_attributes(node: onnx.NodeProto) -> dict[str, object]:
    out: dict[str, object] = {}
    for attr in node.attribute:
        if attr.name in ("kernel_shape", "strides", "dilations", "pads"):
            out[attr.name] = list(attr.ints)
        elif attr.name == "group":
            out[attr.name] = attr.i
    return out


def describe(path: Path) -> None:
    model = onnx.load(str(path))
    graph = model.graph

    # Initializers hold the weights, keyed by the name a node refers to.
    shapes = {init.name: list(init.dims) for init in graph.initializer}

    op_types: Counter[str] = Counter()
    kernel_shapes: Counter[str] = Counter()
    dense_convs = 0
    depthwise_convs = 0
    grouped_convs = 0
    conv_weight_values = 0
    unreadable_convs = 0

    for node in graph.node:
        op_types[node.op_type] += 1
        if node.op_type != "Conv":
            continue

        # input[1] is the weight tensor of a Conv node.
        weight_name = node.input[1] if len(node.input) > 1 else ""
        shape = shapes.get(weight_name)
        if shape is None or len(shape) != 4:
            unreadable_convs += 1
            continue

        out_c, in_c_per_group, kh, kw = shape
        conv_weight_values += out_c * in_c_per_group * kh * kw
        kernel_shapes[f"{kh}x{kw}"] += 1

        group = int(conv_attributes(node).get("group", 1) or 1)
        if in_c_per_group == 1 and out_c > 1:
            depthwise_convs += 1
        elif group > 1:
            grouped_convs += 1
        else:
            dense_convs += 1

    total_params = sum(
        int(_product(init.dims)) for init in graph.initializer
    )

    print(f"\n=== {path.name} ===")
    print(f"file size            : {path.stat().st_size / 1e6:.1f} MB")
    print(f"ONNX opset           : {[o.version for o in model.opset_import]}")
    print(f"graph nodes          : {len(graph.node)}")
    print(f"parameters (all)     : {total_params / 1e6:.2f} M")
    print(f"conv weight values   : {conv_weight_values / 1e6:.2f} M")
    print(f"dense convolutions   : {dense_convs}")
    print(f"depthwise convs      : {depthwise_convs}")
    print(f"grouped convs        : {grouped_convs}")
    print(f"convs unreadable     : {unreadable_convs}")
    print(f"kernel shapes        : {dict(kernel_shapes)}")

    counted = dense_convs + depthwise_convs + grouped_convs
    if counted == 0:
        verdict = "INCONCLUSIVE -- no convolution weights parsed"
    elif depthwise_convs > dense_convs:
        verdict = (
            f"DEPTHWISE-DOMINATED ({depthwise_convs}/{counted}) "
            "-- weak target for a GEMM micro-kernel"
        )
    else:
        verdict = (
            f"DENSE ({dense_convs}/{counted}) -- valid optimisation target"
        )
    print(f"verdict              : {verdict}")

    top_ops = dict(sorted(op_types.items(), key=lambda kv: -kv[1])[:12])
    print(f"op mix (top)         : {top_ops}")

    for value_info in list(graph.input)[:1]:
        dims = [
            d.dim_value or d.dim_param
            for d in value_info.type.tensor_type.shape.dim
        ]
        print(f"input                : {value_info.name} {dims}")
    for value_info in list(graph.output)[:1]:
        dims = [
            d.dim_value or d.dim_param
            for d in value_info.type.tensor_type.shape.dim
        ]
        print(f"output               : {value_info.name} {dims}")


def _product(dims) -> int:
    total = 1
    for dim in dims:
        total *= dim
    return total


def main() -> int:
    paths = [Path(arg) for arg in sys.argv[1:]]
    if not paths:
        print(__doc__)
        return 1

    for path in paths:
        if not path.exists():
            print(f"missing: {path}")
            continue
        describe(path)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
