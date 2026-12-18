extends RefCounted

var font := SystemFont.new()


func _init() -> void:
	font.font_names = PackedStringArray(["Microsoft YaHei UI", "Noto Sans CJK SC"])
	font.font_weight = 600


func render(canvas: CanvasItem, icon: Texture2D, count: int, total: int, near: bool, lit: bool) -> void:
	var objective := "收集星光"
	var hint := "←  →   移动"
	if count < total and near:
		hint = "回头找找遗漏的星光"
	if count == total:
		objective = "点亮灯塔"
		hint = "去灯塔门前" if not near else "E   点亮灯塔"
	if lit:
		objective = "航灯已亮"
		hint = "海上的船有了方向       R   再来一次"
	panel(canvas, Rect2(24, 22, 230, 54))
	canvas.draw_texture_rect(icon, Rect2(36, 29, 45, 39), false)
	canvas.draw_string(font, Vector2(90, 57), objective, HORIZONTAL_ALIGNMENT_LEFT, -1, 21, Color("fff6df"))
	canvas.draw_string(font, Vector2(190, 57), "%d / %d" % [count, total], HORIZONTAL_ALIGNMENT_LEFT, -1, 21, Color("ffcf71"))
	var hint_width := ceilf(font.get_string_size(hint, HORIZONTAL_ALIGNMENT_LEFT, -1, 19).x)
	panel(canvas, Rect2(464 - hint_width / 2, 476, hint_width + 32, 40))
	canvas.draw_string(font, Vector2(480 - hint_width / 2, 503), hint, HORIZONTAL_ALIGNMENT_LEFT, -1, 19, Color("fff6df"))


func panel(canvas: CanvasItem, bounds: Rect2) -> void:
	var style := StyleBoxFlat.new()
	style.bg_color = Color("241935da")
	style.border_color = Color("f2ba6fcc")
	style.set_border_width_all(2)
	style.set_corner_radius_all(8)
	canvas.draw_style_box(style, bounds)
