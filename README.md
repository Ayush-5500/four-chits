# Four Chits

The Indian pass-the-chit game, played on phones with a laptop as the main screen.

Play: https://ayush-5500.github.io/four-chits/

1. Open the page on a laptop and click **Make a room**.
2. Send the room link to your friends. They open it on their phones and type a nickname.
3. Drag the names on the laptop to match how you are sitting, then press Start.
4. Everyone picks up 4 chits. One person at a time passes a chit to the right. The first with 4 the same wins.

Every device needs internet. Messages travel through a free public MQTT relay, so use nicknames.

Rules test: `node test.js`. Uses [MQTT.js](https://github.com/mqttjs/MQTT.js) (MIT, see `mqtt-LICENSE.md`).
