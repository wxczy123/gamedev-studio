extends SceneTree

const Coast := preload("res://coast.gd")
var passed := 0
var failed := 0


func _initialize() -> void:
	call_deferred("run")


func run() -> void:
	var game := load("res://coast.tscn").instantiate() as Coast
	root.add_child(game)
	check(game.collected.is_empty() and not game.lit, "fresh coast")
	check(game.backdrop.get_size() == Vector2(320, 180), "coast texture")
	check(game.keeper.get_size() == Vector2(104, 25), "keeper animation")
	check(game.star.get_size() == Vector2(15, 13), "star texture")

	walk(game, "ui_right", 200)
	check(game.collected.size() == 2 and game.near_tower(), "reached tower missing first star")
	press(game, KEY_E)
	check(not game.lit, "cannot light before collecting all stars")
	walk(game, "ui_left", 250)
	check(game.collected.size() == 3, "return path counts each star once")
	press(game, KEY_E)
	check(not game.lit, "cannot light from a distance")
	walk(game, "ui_right", 250)
	check(game.near_tower(), "tower reachable")
	press(game, KEY_SPACE)
	check(game.lit, "space lights the beacon")
	press(game, KEY_R)
	check(not game.lit and game.collected.is_empty(), "restart clears the coast")
	game.free()

	var tower := load("res://lantern.tscn").instantiate() as Coast
	root.add_child(tower)
	check(tower.near_tower() and tower.collected.size() == 3, "tower checkpoint")
	press(tower, KEY_E)
	check(tower.lit, "E lights the beacon")
	press(tower, KEY_R)
	check(not tower.lit and tower.collected.size() == 3, "checkpoint resets in place")
	tower.free()

	print("Beacon: %d passed, %d failed" % [passed, failed])
	quit(0 if passed == 14 and failed == 0 else 1)


func walk(game: Coast, action: StringName, frames: int) -> void:
	Input.action_press(action)
	for frame in frames:
		game._physics_process(1.0 / 60.0)
	Input.action_release(action)


func press(game: Coast, key: Key) -> void:
	var event := InputEventKey.new()
	event.keycode = key
	event.pressed = true
	game._unhandled_key_input(event)


func check(ok: bool, label: String) -> void:
	if ok:
		passed += 1
	else:
		failed += 1
		push_error("Failed: " + label)
