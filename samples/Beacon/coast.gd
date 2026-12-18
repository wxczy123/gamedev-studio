extends Node2D

const STARS := [32, 152, 224]
const TOWER := 255
const WALK_SPEED := 54.0
const Hud := preload("res://hud.gd")

@export var start_at_tower := false

var player_x := 75.0
var facing := 1
var walking := false
var collected: Array[int] = []
var lit := false
var elapsed := 0.0
var burst_time := 0.0
var burst_position := Vector2.ZERO

var hud := Hud.new()
var capture := false
var backdrop: Texture2D
var keeper: Texture2D
var star: Texture2D


func _ready() -> void:
	# Loading source PNGs directly also supports the first run without an editor import.
	backdrop = load_art("coast")
	keeper = load_art("keeper")
	star = load_art("star")
	reset()
	capture = "--capture" in OS.get_cmdline_user_args()
	if capture:
		if DisplayServer.get_name() == "headless":
			push_error("Capture requires a window.")
			get_tree().quit(1)
			return
		await RenderingServer.frame_post_draw
		var result := get_viewport().get_texture().get_image().save_png("res://preview.png")
		print("Capture: ", error_string(result))
		get_tree().quit(result)


func load_art(asset: String) -> Texture2D:
	var image := Image.load_from_file("res://art/%s.png" % asset)
	return ImageTexture.create_from_image(image)


func reset() -> void:
	player_x = float(TOWER) if start_at_tower else 75.0
	facing = 1
	walking = false
	collected.clear()
	if start_at_tower:
		collected.assign(STARS)
	lit = false
	elapsed = 0.0
	burst_time = 0.0


func _unhandled_key_input(event: InputEvent) -> void:
	if not event.is_pressed() or event.is_echo() or capture:
		return
	if event.keycode == KEY_R:
		reset()
	elif event.keycode == KEY_E or event.keycode == KEY_SPACE:
		light_tower()


func near_tower() -> bool:
	return absf(player_x - TOWER) <= 12.0


func light_tower() -> void:
	if near_tower() and collected.size() == STARS.size() and not lit:
		lit = true
		burst(Vector2(257, 43))
		print("Beacon lit")


func _physics_process(delta: float) -> void:
	if capture:
		return
	elapsed += delta
	burst_time = maxf(0.0, burst_time - delta)
	var right := Input.is_action_pressed("ui_right") or Input.is_key_pressed(KEY_D)
	var left := Input.is_action_pressed("ui_left") or Input.is_key_pressed(KEY_A)
	var direction := int(right) - int(left)
	walking = direction != 0
	if walking:
		facing = direction
		player_x = clampf(player_x + direction * delta * WALK_SPEED, 17.0, 300.0)
	for x: int in STARS:
		if absf(player_x - x) < 9 and not collected.has(x):
			collected.append(x)
			burst(star_position(x))
			print("Starlight %d/%d" % [collected.size(), STARS.size()])
	queue_redraw()


func ground(x: int) -> int:
	if x <= 100:
		return 133
	return 135 - clampi(floori((x - 205) / 3.0), 0, 11)


func star_position(x: int) -> Vector2:
	return Vector2(x, ground(x) - 21 + roundi(2 * sin(elapsed * 3 + x)))


func burst(center: Vector2) -> void:
	burst_position = center
	burst_time = 0.45


func _draw() -> void:
	draw_set_transform(Vector2.ZERO, 0, Vector2(3, 3))
	draw_texture(backdrop, Vector2.ZERO)
	draw_ambient()
	if lit:
		draw_beam()
	for x: int in STARS:
		if not collected.has(x):
			var center := star_position(x)
			glow(center, 17)
			draw_texture(star, center - Vector2(7, 6))
	if burst_time > 0:
		for i in 10:
			var offset := Vector2.RIGHT.rotated(i * TAU / 10) * (0.5 - burst_time) * 46
			draw_rect(Rect2((burst_position + offset).round(), Vector2(2, 2)), Color("fff8b9", burst_time * 2.2))
	draw_keeper()
	draw_set_transform(Vector2.ZERO)
	hud.render(self, star, collected.size(), STARS.size(), near_tower(), lit)


func draw_keeper() -> void:
	var feet := Vector2(roundi(player_x), ground(roundi(player_x)))
	var frame := floori(elapsed * 9) % 4 if walking else 0
	var bob := 1 if not walking and sin(elapsed * 3) > 0.65 else 0
	draw_rect(Rect2(feet - Vector2(9, 1), Vector2(18, 2)), Color("34163799"))
	draw_set_transform(feet * 3, 0, Vector2(facing * 3, 3))
	draw_texture_rect_region(keeper, Rect2(-17, -25 + bob, 26, 25), Rect2(frame * 26, 0, 26, 25))


func draw_ambient() -> void:
	for i in 28:
		var phase := elapsed * 2 + i
		var x := roundi((i * 47) % 320 + cos(phase) * 4)
		var y := roundi(92 + (i * 23) % 75 + sin(phase) * 3)
		draw_rect(Rect2(x, y, 1, 1), Color("fff98a", 0.5 + 0.5 * sin(phase)))
	for i in 14:
		var phase := elapsed * 3 + i
		var x := roundi(122 + (i * 7) % 27 + cos(phase) * 2)
		draw_rect(Rect2(x, 96 + (i * 5) % 25, 4, 1), Color("ffffd4", 0.4 + 0.4 * cos(phase)))


func glow(center: Vector2, radius: int) -> void:
	for i in 17:
		var strength := i / 17.0
		draw_circle(center, radius * (1 - strength), Color("ffbf42", 0.008 + strength * 0.15))


func draw_beam() -> void:
	var center := Vector2(257, 43)
	var y := 47 + sin(elapsed * 1.6) * 34
	for i in 5:
		var spread := 8 + i * 5
		var vertices := PackedVector2Array([center, Vector2(0, y - spread), Vector2(0, y + spread)])
		draw_colored_polygon(vertices, Color("fffeb4", 0.12))
	glow(center, 48)
	draw_rect(Rect2(253, 40, 9, 6), Color("fffcca"))
	draw_rect(Rect2(254, 37, 7, 12), Color("fffcca"))
