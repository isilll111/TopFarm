# TopFarm

Kıyı Çiftliği is a single-page farming game built with HTML Canvas.

Run `python3 -m http.server 8000` in the project directory and open `http://localhost:8000` to play. Use WASD or the arrow keys to move; click or tap a tile to select it and walk there. Choose **İşlem** to prepare soil, plant, or harvest. The 9-slot inventory hotbar at the bottom shows only items currently in the backpack, followed by empty slots; duplicate crop produce types are not shown. Press **1–9** or tap a slot to select an item (seeds are used for planting). Use **Uykuya geç** to begin the night and advance to the next day.

The isometric scene includes 8-direction character movement, animated walking and idle poses, generated footstep audio, drifting and walking animals, wind-swaying trees and crops, and depth-sorted map entities.

The pixel-art pass adds crisp nearest-neighbor rendering, textured tiles, blocky foliage and crop stages, detailed farm buildings, and a more readable directional character sprite.

The expanded farm loop includes automatic browser saves, seasonal crops and weather, seed/produce/feed inventory, a capacity-limited upgraded barn, a seed and land shop, daily town orders, feeding and collecting from animal types, daily quests and permanent achievements, pause/help/settings menus, reduced-motion support, and keyboard/touch-friendly controls. Save data stays in the current browser on the current device.

The field is rendered as one continuous, irregular-edged grass surface instead of bordered tile diamonds. Scattered grass, flowers, stones, and small tilled-soil patches keep the isometric gameplay grid invisible while tile selection and planting remain intact.

Harvest yields vary by crop: turnips and pumpkins produce 2–3, wheat 3–5, and strawberries 2–4 items per plant. Upgrading the barn to level 3 adds one more item to each harvest. The farm menu uses a larger, scrollable layout with larger cards and controls.

The player collides with farm buildings, trees, and animals instead of walking through them. Selecting an animal and using **İşlem**, or choosing feed/collect from the Animals menu, walks the player over first and performs the interaction once nearby.

The in-game clock advances while the farm is open: daytime lasts about 90 seconds, followed by a dark 20-second night. Dawn starts the next day and grows seasonal crops. **Uykuya geç** begins night early; opening the pause menu stops the clock.

The circular sky compass at the top follows the day from sunrise through morning, noon, sunset, night and dawn. Sleeping begins with a short fully dark screen, then a warm orange sunrise before the next day starts.

The farm is presented as an irregular island surrounded by water. Wheat harvests add both wheat and straw to the backpack; straw and purchased feed can both be used to feed animals. A fixed-name Toprak character can be customized in the opening guide or settings. Inventory controls remain in the backpack, while settings and help are separated from its inventory tabs.

Locked farm parcels are shown as clearly marked, dashed diamond regions with posts, large lock signs, and opening prices. Tapping or moving onto a locked parcel shows its parcel cost.

The game code is split between `index.html`, `styles.css`, `game.js`, and reusable logic in `src/game-logic.js`. Saves are versioned and backed up in the browser; saves from a newer game version are kept read-only rather than overwritten. Animal purchases have a 12-animal limit and use an open pasture spot.

Run `npm test` to execute the logic tests (Node.js 18 or newer).