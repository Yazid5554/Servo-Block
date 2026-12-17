// --- 1. SETUP UI SLIDER SERVO KIRI ---
        const servos = [
            { id: 1, name: "Servo 1 (Base)", min: 0, max: 180, default: 90 },
            { id: 2, name: "Servo 2 (Shoulder)", min: 0, max: 180, default: 90 },
            { id: 3, name: "Servo 3 (Elbow)", min: 0, max: 180, default: 90 },
            { id: 4, name: "Servo 4 (Wrist P)", min: 0, max: 180, default: 90 },
            { id: 5, name: "Servo 5 (Wrist R)", min: 0, max: 180, default: 90 },
            { id: 6, name: "Servo 6 (Gripper)", min: 10, max: 73, default: 40 }
        ];

        const controlPanel = document.getElementById('servo-controls');
        servos.forEach(servo => {
            const div = document.createElement('div');
            div.className = 'servo-control';
            div.innerHTML = `
                <div class="servo-header">
                    <span>${servo.name}</span>
                    <span id="val-${servo.id}">${servo.default}°</span>
                </div>
                <input type="range" id="slider-${servo.id}" min="${servo.min}" max="${servo.max}" value="${servo.default}" oninput="updateServoUI(${servo.id}, this.value)">
            `;
            controlPanel.appendChild(div);
        });

        // Update teks dan slider saat manual / dari kode
        function updateServoUI(id, value) {
            document.getElementById(`val-${id}`).innerText = `${value}°`;
            document.getElementById(`slider-${id}`).value = value;
            console.log(`Perintah: Servo ${id} ke sudut ${value}°`);
        }

        // --- 2. SETUP GOOGLE BLOCKLY (KUSTOM BLOK) ---

        // Membuat desain blok 'set_servo'
        Blockly.Blocks['set_servo'] = {
            init: function () {
                this.appendDummyInput()
                    .appendField("Gerakkan")
                    .appendField(new Blockly.FieldDropdown([
                        ["Servo 1 (Base)", "1"], ["Servo 2 (Shoulder)", "2"],
                        ["Servo 3 (Elbow)", "3"], ["Servo 4 (Wrist Pitch)", "4"],
                        ["Servo 5 (Wrist Roll)", "5"], ["Servo 6 (Gripper)", "6"]
                    ]), "SERVO_ID")
                    .appendField("ke sudut");
                this.appendValueInput("ANGLE").setCheck("Number");
                this.appendDummyInput().appendField("derajat");
                this.setInputsInline(true);
                this.setPreviousStatement(true, null);
                this.setNextStatement(true, null);
                this.setColour(120); // Warna Hijau
                this.setTooltip("Menggerakkan servo ke sudut tertentu.");
            }
        };

        // Membuat desain blok 'delay' (Jeda)
        Blockly.Blocks['delay'] = {
            init: function () {
                this.appendDummyInput().appendField("Tunggu selama");
                this.appendValueInput("TIME").setCheck("Number");
                this.appendDummyInput().appendField("detik");
                this.setInputsInline(true);
                this.setPreviousStatement(true, null);
                this.setNextStatement(true, null);
                this.setColour(160); // Warna Kuning/Oranye
            }
        };

        // Mengubah blok 'set_servo' menjadi kode JavaScript
        Blockly.JavaScript['set_servo'] = function (block) {
            const servoId = block.getFieldValue('SERVO_ID');
            const angle = Blockly.JavaScript.valueToCode(block, 'ANGLE', Blockly.JavaScript.ORDER_ATOMIC) || '90';
            // Ini akan memanggil fungsi updateServoUI di sisi browser kita
            return `updateServoUI(${servoId}, ${angle});\n`;
        };

        // Mengubah blok 'delay' menjadi kode JavaScript (menggunakan Promise)
        Blockly.JavaScript['delay'] = function (block) {
            const time = Blockly.JavaScript.valueToCode(block, 'TIME', Blockly.JavaScript.ORDER_ATOMIC) || '1';
            return `await new Promise(resolve => setTimeout(resolve, ${time} * 1000));\n`;
        };

        // Memasukkan Blockly ke div #blocklyDiv
        const workspace = Blockly.inject('blocklyDiv', {
            toolbox: document.getElementById('toolbox'),
            grid: { spacing: 20, length: 3, colour: '#ccc', snap: true }
        });

        // --- 3. EKSEKUSI KODE DARI WORKSPACE ---
        function runSequence() {
            // Ambil kode JavaScript dari blok yang disusun user
            const code = Blockly.JavaScript.workspaceToCode(workspace);

            if (!code) {
                alert("Area pemrograman masih kosong!");
                return;
            }

            // Membungkusnya dalam Async Function agar "Tunggu" (delay) bisa bekerja
            const asyncCode = `
                (async () => {
                    try {
                        ${code}
                        alert("✅ Eksekusi selesai!");
                    } catch (e) {
                        console.error("Terjadi error: ", e);
                    }
                })();
            `;

            // Jalankan kodenya
            eval(asyncCode);
        }