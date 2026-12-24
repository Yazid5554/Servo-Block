let isRunning = false;
        let currentRunId = 0;
        let workspace = null;
        const savedPoses = {};
        // Firmware protocol: 'ik' (ROBOT ARM 6-DOF IK) or 'legacy' (b,s,e,wp,wr,g,sp,hold CSV)
        let robotProtocol = 'ik';
        let warnedLegacyBlockInIK = false;
        // Matches legacy ESP32 firmware durationTable[11]
        const ESP_DURATION_TABLE = [0, 3000, 2500, 2000, 1500, 1200, 900, 600, 400, 200, 0];
        // Referensi skala 100% untuk blok IK Persentase (mm)
        // X(+): Kanan | X(-): Kiri | Y(+): Depan | Z(+): Atas | Z(-): Bawah
        const IK_PERCENT_MAX = { x: 100, y: 200, z: 150 };

        // ======================================================================
        // 1. CATEGORY SIDEBAR DATA & RENDERING
        // ======================================================================
        const categories = [
            {
                name: 'Events',
                color: '#FFBF00',
                icon: `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M13 2L4.5 13.5H11.5L10.5 22L19.5 10.5H12.5L13 2Z" fill="#FFBF00" stroke="#F59E0B" stroke-width="1.2" stroke-linejoin="round"/></svg>`
            },
            {
                name: 'Control',
                color: '#FFAB19',
                icon: `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M17 2L21 6L17 10" stroke="#FFAB19" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 11V9C3 7.34315 4.34315 6 6 6H20" stroke="#FFAB19" stroke-width="2.4" stroke-linecap="round"/><path d="M7 22L3 18L7 14" stroke="#FFAB19" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 13V15C21 16.6569 19.6569 18 18 18H4" stroke="#FFAB19" stroke-width="2.4" stroke-linecap="round"/></svg>`
            },
            {
                name: 'Motion',
                color: '#4C97FF',
                icon: `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M5 18L11.5 12.5L15.5 7L19 5" stroke="#4C97FF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="5" cy="18" r="2.5" fill="#4C97FF"/><circle cx="11.5" cy="12.5" r="2.5" fill="#4C97FF"/><circle cx="19" cy="5" r="2.5" fill="#4C97FF"/></svg>`
            }
        ];

        function buildCategorySidebar() {
            const sidebar = document.getElementById('categorySidebar');
            if (!sidebar) return;
            sidebar.innerHTML = '';
            categories.forEach((cat, idx) => {
                const item = document.createElement('div');
                item.className = 'cat-item' + (idx === 0 ? ' active' : '');
                item.dataset.categoryName = cat.name;
                item.innerHTML = `
                    <div class="cat-icon">${cat.icon}</div>
                    <div class="cat-label">${cat.name}</div>
                `;
                item.addEventListener('click', () => selectCategory(cat.name, item));
                sidebar.appendChild(item);
            });
        }

        function selectCategory(name, element) {
            // Highlight active sidebar item
            document.querySelectorAll('.cat-item').forEach(el => el.classList.remove('active'));
            element.classList.add('active');

            // Open the corresponding Blockly toolbox category
            if (workspace) {
                const toolbox = workspace.getToolbox();
                if (toolbox) {
                    const cats = toolbox.getToolboxItems();
                    for (let i = 0; i < cats.length; i++) {
                        if (cats[i].getName && cats[i].getName() === name) {
                            toolbox.setSelectedItem(cats[i]);
                            break;
                        }
                    }
                }
            }
        }

        // ======================================================================
        // 2. CUSTOM BLOCK DEFINITIONS
        // ======================================================================
        function defineCustomBlocks() {
            // --- EVENTS ---
            const greenFlagSvg = 'data:image/svg+xml;utf8,' + encodeURIComponent(
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M5 3v18" stroke="#2e7d32" stroke-width="2.5" stroke-linecap="round"/><path d="M6 4h11l-2.2 4L17 12H6z" fill="#4caf50" stroke="#2e7d32" stroke-width="1.2" stroke-linejoin="round"/></svg>'
            );
            Blockly.Blocks['event_whenflagclicked'] = {
                init: function() {
                    this.hat = 'cap';
                    this.appendDummyInput()
                        .appendField("when")
                        .appendField(new Blockly.FieldImage(greenFlagSvg, 18, 18, "flag"))
                        .appendField("clicked");
                    this.setNextStatement(true, null);
                    this.setColour('#FFBF00');
                    this.setTooltip("Dijalankan saat tombol bendera hijau diklik");
                }
            };
            Blockly.JavaScript.forBlock['event_whenflagclicked'] = function() { return ''; };

            Blockly.Blocks['event_whenkeypressed'] = {
                init: function() {
                    this.appendDummyInput()
                        .appendField("when")
                        .appendField(new Blockly.FieldDropdown([
                            ["space","space"],["enter","enter"],["up arrow","up"],
                            ["down arrow","down"],["left arrow","left"],["right arrow","right"],
                            ["any key","any"]
                        ]), "KEY")
                        .appendField("key pressed");
                    this.setNextStatement(true, null);
                    this.setColour('#FFBF00');
                }
            };
            Blockly.JavaScript.forBlock['event_whenkeypressed'] = function() { return ''; };

            // --- CONTROL ---
            Blockly.Blocks['control_wait'] = {
                init: function() {
                    this.appendValueInput("DURATION").setCheck("Number").appendField("wait");
                    this.appendDummyInput().appendField("seconds");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#FFAB19');
                }
            };
            Blockly.JavaScript.forBlock['control_wait'] = function(block) {
                var d = Blockly.JavaScript.valueToCode(block, 'DURATION', Blockly.JavaScript.ORDER_ATOMIC) || '1';
                return `await waitSec(${d});\n`;
            };

            Blockly.Blocks['control_repeat'] = {
                init: function() {
                    this.appendValueInput("TIMES").setCheck("Number").appendField("repeat");
                    this.appendDummyInput().appendField("times");
                    this.appendStatementInput("SUBSTACK").appendField("do");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#FFAB19');
                }
            };
            Blockly.JavaScript.forBlock['control_repeat'] = function(block) {
                var t = Blockly.JavaScript.valueToCode(block, 'TIMES', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var b = Blockly.JavaScript.statementToCode(block, 'SUBSTACK');
                return `for (let i = 0; i < ${t} && getIsRunning(); i++) {\n${b}if (!getIsRunning()) break;\nawait new Promise(r=>setTimeout(r,10));\n}\n`;
            };

        Blockly.Blocks['control_forever'] = {
            init: function() {
                this.appendDummyInput().appendField("forever");
                this.appendStatementInput("SUBSTACK");
                this.setPreviousStatement(true, null);
                this.setColour('#FFAB19');
                this.setTooltip("Ulangi blok di dalam secara terus-menerus selamanya");
            }
        };
        Blockly.JavaScript.forBlock['control_forever'] = function(block) {
            var b = Blockly.JavaScript.statementToCode(block, 'SUBSTACK');
            if (!b || b.trim() === '') {
                return `showToast("⚠️ Blok forever kosong! Masukkan blok gerakan ke dalam blok forever.");\nawait waitSec(1);\n`;
            }
            return `while(getIsRunning()) {\n${b}if (!getIsRunning()) break;\nawait waitSec(0.05);\n}\n`;
        };

            Blockly.Blocks['control_if'] = {
                init: function() {
                    this.appendValueInput("CONDITION").setCheck("Boolean").appendField("if");
                    this.appendDummyInput().appendField("then");
                    this.appendStatementInput("SUBSTACK");
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#FFAB19');
                }
            };
            Blockly.JavaScript.forBlock['control_if'] = function(block) {
                var cond = Blockly.JavaScript.valueToCode(block, 'CONDITION', Blockly.JavaScript.ORDER_ATOMIC) || 'false';
                var b = Blockly.JavaScript.statementToCode(block, 'SUBSTACK');
                return `if (${cond}) {\n${b}}\n`;
            };

            Blockly.Blocks['control_if_else'] = {
                init: function() {
                    this.appendValueInput("CONDITION").setCheck("Boolean").appendField("if");
                    this.appendDummyInput().appendField("then");
                    this.appendStatementInput("SUBSTACK");
                    this.appendDummyInput().appendField("else");
                    this.appendStatementInput("SUBSTACK2");
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#FFAB19');
                }
            };
            Blockly.JavaScript.forBlock['control_if_else'] = function(block) {
                var cond = Blockly.JavaScript.valueToCode(block, 'CONDITION', Blockly.JavaScript.ORDER_ATOMIC) || 'false';
                var b1 = Blockly.JavaScript.statementToCode(block, 'SUBSTACK');
                var b2 = Blockly.JavaScript.statementToCode(block, 'SUBSTACK2');
                return `if (${cond}) {\n${b1}} else {\n${b2}}\n`;
            };

            // --- SENSING ---
            Blockly.Blocks['sensing_timer'] = {
                init: function() {
                    this.appendDummyInput().appendField("timer");
                    this.setOutput(true, "Number");
                    this.setColour('#5CB1D6');
                }
            };
            Blockly.JavaScript.forBlock['sensing_timer'] = function() {
                return ['((performance.now() - _timerStart) / 1000)', Blockly.JavaScript.ORDER_ATOMIC];
            };

            Blockly.Blocks['sensing_reset_timer'] = {
                init: function() {
                    this.appendDummyInput().appendField("reset timer");
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#5CB1D6');
                }
            };
            Blockly.JavaScript.forBlock['sensing_reset_timer'] = function() {
                return '_timerStart = performance.now();\n';
            };

            Blockly.Blocks['sensing_ask'] = {
                init: function() {
                    this.appendValueInput("QUESTION").setCheck("String").appendField("ask");
                    this.appendDummyInput().appendField("and wait");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#5CB1D6');
                }
            };
            Blockly.JavaScript.forBlock['sensing_ask'] = function(block) {
                var q = Blockly.JavaScript.valueToCode(block, 'QUESTION', Blockly.JavaScript.ORDER_ATOMIC) || '""';
                return `_answer = prompt(${q}) || '';\n`;
            };

            // --- MOTION (Robot ARM) ---
            Blockly.Blocks['arm_set_servo'] = {
                init: function() {
                    this.appendDummyInput().appendField("set servo")
                        .appendField(new Blockly.FieldDropdown([
                            ["1 (Base)", "1"], ["2 (Shoulder)", "2"],
                            ["3 (Elbow)", "3"], ["4 (Wrist P)", "4"],
                            ["5 (Wrist R)", "5"]
                        ]), "SERVO_ID")
                        .appendField("to");
                    this.appendValueInput("ANGLE").setCheck("Number");
                    this.appendDummyInput().appendField("°");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                }
            };
            Blockly.JavaScript.forBlock['arm_set_servo'] = function(block) {
                var id = block.getFieldValue('SERVO_ID') || block.getFieldValue('SERVO') || '1';
                var angle = Blockly.JavaScript.valueToCode(block, 'ANGLE', Blockly.JavaScript.ORDER_ATOMIC) || block.getFieldValue('ANGLE') || '90';
                return `await updateServo(${id}, ${angle});\n`;
            };

            Blockly.Blocks['arm_gripper'] = {
                init: function() {
                    this.appendDummyInput().appendField("set Gripper (Servo 6) to");
                    this.appendValueInput("STATE").setCheck("Number");
                    this.appendDummyInput().appendField("°");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                }
            };
            Blockly.JavaScript.forBlock['arm_gripper'] = function(block) {
                var s = Blockly.JavaScript.valueToCode(block, 'STATE', Blockly.JavaScript.ORDER_ATOMIC) || block.getFieldValue('STATE') || '40';
                return `await updateServo(6, ${s});\n`;
            };

            Blockly.Blocks['arm_move_smooth'] = {
                init: function() {
                    this.appendDummyInput().appendField("move servo")
                        .appendField(new Blockly.FieldDropdown([
                            ["1 (Base)", "1"], ["2 (Shoulder)", "2"],
                            ["3 (Elbow)", "3"], ["4 (Wrist P)", "4"],
                            ["5 (Wrist R)", "5"], ["6 (Gripper)", "6"]
                        ]), "SERVO_ID")
                        .appendField("to");
                    this.appendValueInput("ANGLE").setCheck("Number");
                    this.appendDummyInput().appendField("° at speed");
                    this.appendValueInput("SPEED").setCheck("Number");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                }
            };
            Blockly.JavaScript.forBlock['arm_move_smooth'] = function(block) {
                var id = block.getFieldValue('SERVO_ID') || block.getFieldValue('SERVO') || '1';
                var angle = Blockly.JavaScript.valueToCode(block, 'ANGLE', Blockly.JavaScript.ORDER_ATOMIC) || block.getFieldValue('ANGLE') || '90';
                var speed = Blockly.JavaScript.valueToCode(block, 'SPEED', Blockly.JavaScript.ORDER_ATOMIC) || block.getFieldValue('SPEED') || '50';
                return `await smoothServo(${id}, ${angle}, ${speed});\n`;
            };

            Blockly.Blocks['arm_home_position'] = {
                init: function() {
                    this.appendDummyInput().appendField("🏠 go to home position");
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                }
            };
            Blockly.JavaScript.forBlock['arm_home_position'] = function() {
                return `await goHomeSmooth(30);\n`;
            };

            Blockly.Blocks['arm_set_all_servos'] = {
                init: function() {
                    this.appendDummyInput().appendField("move all 6 servos:");
                    this.appendValueInput("S1").setCheck("Number").appendField("S1");
                    this.appendValueInput("S2").setCheck("Number").appendField("S2");
                    this.appendValueInput("S3").setCheck("Number").appendField("S3");
                    this.appendValueInput("S4").setCheck("Number").appendField("S4");
                    this.appendValueInput("S5").setCheck("Number").appendField("S5");
                    this.appendValueInput("S6").setCheck("Number").appendField("S6");
                    this.appendValueInput("SPEED").setCheck("Number").appendField("at speed");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                }
            };
            Blockly.JavaScript.forBlock['arm_set_all_servos'] = function(block) {
                var vals = [];
                for (let i = 1; i <= 6; i++) {
                    vals.push(Blockly.JavaScript.valueToCode(block, 'S'+i, Blockly.JavaScript.ORDER_ATOMIC) || '90');
                }
                var speed = Blockly.JavaScript.valueToCode(block, 'SPEED', Blockly.JavaScript.ORDER_ATOMIC) || '50';
                return `await moveAllServos(${vals.join(', ')}, ${speed});\n`;
            };

            // =====================================================================
            // --- MECHANICAL ARM (uCode / Scratch Robotic ARM Blocks) ---
            // =====================================================================

            // 1. Mechanical arm reset
            Blockly.Blocks['arm_mech_reset'] = {
                init: function() {
                    this.appendDummyInput().appendField("Mechanical arm reset");
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                    this.setTooltip("Reset posisi robot arm ke posisi awal (HOME)");
                }
            };
            Blockly.JavaScript.forBlock['arm_mech_reset'] = function() {
                return `await mechanicalArmReset();\n`;
            };

            // 1a. Unified IK 6-DOF XYZ block (sesuai spesifikasi dosen)
            Blockly.Blocks['arm_ik_6dof_xyz'] = {
                init: function() {
                    this.appendDummyInput().appendField("📐 IK 6-DOF XYZ:  X");
                    this.appendValueInput("X").setCheck("Number");
                    this.appendDummyInput().appendField("Y");
                    this.appendValueInput("Y").setCheck("Number");
                    this.appendDummyInput().appendField("Z");
                    this.appendValueInput("Z").setCheck("Number");
                    this.appendDummyInput()
                        .appendField("mm")
                        .appendField(new Blockly.FieldDropdown([
                            ["Auto-Pitch", "auto"],
                            ["Manual Pitch", "manual"]
                        ]), "PITCH_MODE")
                        .appendField("P");
                    this.appendValueInput("P").setCheck("Number");
                    this.appendDummyInput().appendField("° durasi");
                    this.appendValueInput("TIME").setCheck("Number");
                    this.appendDummyInput().appendField("ms");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                    this.setTooltip("X(+): Kanan | X(-): Kiri | Y(+): Depan/menjauh | Z(+): Atas | Z(-): Bawah. Auto-Pitch mengabaikan P; Manual Pitch mengirim P. durasi = waktu minimum langkah (ms).");
                }
            };
            Blockly.JavaScript.forBlock['arm_ik_6dof_xyz'] = function(block) {
                var x = Blockly.JavaScript.valueToCode(block, 'X', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var y = Blockly.JavaScript.valueToCode(block, 'Y', Blockly.JavaScript.ORDER_ATOMIC) || '200';
                var z = Blockly.JavaScript.valueToCode(block, 'Z', Blockly.JavaScript.ORDER_ATOMIC) || '150';
                var mode = block.getFieldValue('PITCH_MODE') || 'auto';
                var p = Blockly.JavaScript.valueToCode(block, 'P', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var t = Blockly.JavaScript.valueToCode(block, 'TIME', Blockly.JavaScript.ORDER_ATOMIC) || '1000';
                var pitchArg = mode === 'manual' ? p : 'null';
                return `await moveIK(${x}, ${y}, ${z}, ${pitchArg}, ${t});\n`;
            };

            // 1a-2. IK Persentase: X % Y % Z % [Auto-Pitch / Manual Pitch] P ° durasi ms
            Blockly.Blocks['arm_ik_persentase'] = {
                init: function() {
                    this.appendDummyInput().appendField("📊 IK Persentase:  X");
                    this.appendValueInput("XP").setCheck("Number");
                    this.appendDummyInput().appendField("%  Y");
                    this.appendValueInput("YP").setCheck("Number");
                    this.appendDummyInput().appendField("%  Z");
                    this.appendValueInput("ZP").setCheck("Number");
                    this.appendDummyInput()
                        .appendField("%")
                        .appendField(new Blockly.FieldDropdown([
                            ["Auto-Pitch", "auto"],
                            ["Manual Pitch", "manual"]
                        ]), "PITCH_MODE")
                        .appendField("P");
                    this.appendValueInput("P").setCheck("Number");
                    this.appendDummyInput().appendField("° durasi");
                    this.appendValueInput("TIME").setCheck("Number");
                    this.appendDummyInput().appendField("ms");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                    this.setTooltip("Posisi berbasis persentase dari skala referensi 100% = (X:100, Y:200, Z:150) mm. Contoh: X=0%, Y=50%, Z=50% → X0 Y100 Z75 mm. Mendukung X(-100..100%), Y(0..100%), Z(-100..100%).");
                }
            };
            Blockly.JavaScript.forBlock['arm_ik_persentase'] = function(block) {
                var xp = Blockly.JavaScript.valueToCode(block, 'XP', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var yp = Blockly.JavaScript.valueToCode(block, 'YP', Blockly.JavaScript.ORDER_ATOMIC) || '50';
                var zp = Blockly.JavaScript.valueToCode(block, 'ZP', Blockly.JavaScript.ORDER_ATOMIC) || '50';
                var mode = block.getFieldValue('PITCH_MODE') || 'auto';
                var p = Blockly.JavaScript.valueToCode(block, 'P', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var t = Blockly.JavaScript.valueToCode(block, 'TIME', Blockly.JavaScript.ORDER_ATOMIC) || '1000';
                var pitchArg = mode === 'manual' ? p : 'null';
                return `await moveIKPercent(${xp}, ${yp}, ${zp}, ${pitchArg}, ${t});\n`;
            };

            // 1b. Move IK: X Y Z (mm), capit mendatar / auto pitch
            Blockly.Blocks['arm_ik_move_xyz'] = {
                init: function() {
                    this.appendDummyInput().appendField("Move IK: X");
                    this.appendValueInput("X").setCheck("Number");
                    this.appendDummyInput().appendField("Y");
                    this.appendValueInput("Y").setCheck("Number");
                    this.appendDummyInput().appendField("Z");
                    this.appendValueInput("Z").setCheck("Number");
                    this.appendDummyInput().appendField("mm");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                    this.setTooltip("X(+): Kanan | X(-): Kiri | Y(+): Depan/menjauh | Z(+): Atas | Z(-): Bawah — format: X0 Y200 Z150");
                }
            };
            Blockly.JavaScript.forBlock['arm_ik_move_xyz'] = function(block) {
                var x = Blockly.JavaScript.valueToCode(block, 'X', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var y = Blockly.JavaScript.valueToCode(block, 'Y', Blockly.JavaScript.ORDER_ATOMIC) || '200';
                var z = Blockly.JavaScript.valueToCode(block, 'Z', Blockly.JavaScript.ORDER_ATOMIC) || '150';
                return `await moveIK(${x}, ${y}, ${z}, null);\n`;
            };

            // 1c. Move IK with Pitch: X Y Z (mm) P (deg)
            Blockly.Blocks['arm_ik_move_xyzp'] = {
                init: function() {
                    this.appendDummyInput().appendField("Move IK: X");
                    this.appendValueInput("X").setCheck("Number");
                    this.appendDummyInput().appendField("Y");
                    this.appendValueInput("Y").setCheck("Number");
                    this.appendDummyInput().appendField("Z");
                    this.appendValueInput("Z").setCheck("Number");
                    this.appendDummyInput().appendField("mm  Pitch");
                    this.appendValueInput("P").setCheck("Number");
                    this.appendDummyInput().appendField("°");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                    this.setTooltip("X(+): Kanan | X(-): Kiri | Y(+): Depan/menjauh | Z(+): Atas | Z(-): Bawah — contoh: X-50 Y180 Z50 P-90");
                }
            };
            Blockly.JavaScript.forBlock['arm_ik_move_xyzp'] = function(block) {
                var x = Blockly.JavaScript.valueToCode(block, 'X', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var y = Blockly.JavaScript.valueToCode(block, 'Y', Blockly.JavaScript.ORDER_ATOMIC) || '180';
                var z = Blockly.JavaScript.valueToCode(block, 'Z', Blockly.JavaScript.ORDER_ATOMIC) || '100';
                var p = Blockly.JavaScript.valueToCode(block, 'P', Blockly.JavaScript.ORDER_ATOMIC) || '-90';
                return `await moveIK(${x}, ${y}, ${z}, ${p});\n`;
            };

            // 2. Set axis angle: joint 1 (0) joint 2 (0) joint 3 (0) , running time (400) ms
            Blockly.Blocks['arm_mech_set_axes'] = {
                init: function() {
                    this.appendDummyInput().appendField("Set axis angle: joint 1");
                    this.appendValueInput("JOINT1").setCheck("Number");
                    this.appendDummyInput().appendField("joint 2");
                    this.appendValueInput("JOINT2").setCheck("Number");
                    this.appendDummyInput().appendField("joint 3");
                    this.appendValueInput("JOINT3").setCheck("Number");
                    this.appendDummyInput().appendField(", running time");
                    this.appendValueInput("TIME").setCheck("Number");
                    this.appendDummyInput().appendField("ms");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                    this.setTooltip("Atur sudut 3 sendi utama (joint 1=Base, joint 2=Shoulder, joint 3=Elbow) dalam durasi milidetik");
                }
            };
            Blockly.JavaScript.forBlock['arm_mech_set_axes'] = function(block) {
                var j1 = Blockly.JavaScript.valueToCode(block, 'JOINT1', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var j2 = Blockly.JavaScript.valueToCode(block, 'JOINT2', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var j3 = Blockly.JavaScript.valueToCode(block, 'JOINT3', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var t = Blockly.JavaScript.valueToCode(block, 'TIME', Blockly.JavaScript.ORDER_ATOMIC) || '400';
                return `await setMechanicalArmAxes(${j1}, ${j2}, ${j3}, ${t});\n`;
            };

            // 3. Set axis angle [joint1 v] angle (0) , running time (400) ms
            Blockly.Blocks['arm_mech_set_single_axis'] = {
                init: function() {
                    this.appendDummyInput()
                        .appendField("Set axis angle")
                        .appendField(new Blockly.FieldDropdown([
                            ["joint1", "1"], ["joint2", "2"], ["joint3", "3"],
                            ["joint4", "4"], ["joint5", "5"], ["joint6", "6"]
                        ]), "JOINT")
                        .appendField("angle");
                    this.appendValueInput("ANGLE").setCheck("Number");
                    this.appendDummyInput().appendField(", running time");
                    this.appendValueInput("TIME").setCheck("Number");
                    this.appendDummyInput().appendField("ms");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                    this.setTooltip("Atur sudut sendi tertentu (joint 1-6) dalam durasi milidetik");
                }
            };
            Blockly.JavaScript.forBlock['arm_mech_set_single_axis'] = function(block) {
                var joint = block.getFieldValue('JOINT') || '1';
                var angle = Blockly.JavaScript.valueToCode(block, 'ANGLE', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var t = Blockly.JavaScript.valueToCode(block, 'TIME', Blockly.JavaScript.ORDER_ATOMIC) || '400';
                return `await setMechanicalArmSingleAxis(${joint}, ${angle}, ${t});\n`;
            };

            // 4. Move to position: R (24) H (0) θ (0) , runtime (600) ms
            Blockly.Blocks['arm_mech_move_polar'] = {
                init: function() {
                    this.appendDummyInput().appendField("Move to position: R");
                    this.appendValueInput("R").setCheck("Number");
                    this.appendDummyInput().appendField("H");
                    this.appendValueInput("H").setCheck("Number");
                    this.appendDummyInput().appendField("θ");
                    this.appendValueInput("THETA").setCheck("Number");
                    this.appendDummyInput().appendField(", runtime");
                    this.appendValueInput("TIME").setCheck("Number");
                    this.appendDummyInput().appendField("ms");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                    this.setTooltip("Klik kolom angka untuk membuka visualizer robot arm dan mengatur posisi R, H, θ");
                },
                customContextMenu: function(options) {
                    options.push({
                        text: "🦾 Open Move to Position Visualizer",
                        enabled: true,
                        callback: () => {
                            if (window.openPolarModal) window.openPolarModal(this);
                        }
                    });
                }
            };
            Blockly.JavaScript.forBlock['arm_mech_move_polar'] = function(block) {
                var r = Blockly.JavaScript.valueToCode(block, 'R', Blockly.JavaScript.ORDER_ATOMIC) || '24';
                var h = Blockly.JavaScript.valueToCode(block, 'H', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var th = Blockly.JavaScript.valueToCode(block, 'THETA', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var t = Blockly.JavaScript.valueToCode(block, 'TIME', Blockly.JavaScript.ORDER_ATOMIC) || '600';
                return `await moveMechanicalArmPolar(${r}, ${h}, ${th}, ${t});\n`;
            };

            // 5. Set the Gripper Angle to (0)
            Blockly.Blocks['arm_mech_set_gripper_angle'] = {
                init: function() {
                    this.appendDummyInput().appendField("Set the Gripper Angle to");
                    this.appendValueInput("ANGLE").setCheck("Number");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                    this.setTooltip("Atur sudut capit gripper (0-180 derajat)");
                }
            };
            Blockly.JavaScript.forBlock['arm_mech_set_gripper_angle'] = function(block) {
                var a = Blockly.JavaScript.valueToCode(block, 'ANGLE', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                return `await setMechanicalGripperAngle(${a});\n`;
            };

            // 6. Gripper [open v]
            Blockly.Blocks['arm_mech_gripper_action'] = {
                init: function() {
                    this.appendDummyInput()
                        .appendField("Gripper")
                        .appendField(new Blockly.FieldDropdown([
                            ["open", "open"],
                            ["close", "close"]
                        ]), "ACTION");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                    this.setTooltip("Buka atau tutup gripper robot");
                }
            };
            Blockly.JavaScript.forBlock['arm_mech_gripper_action'] = function(block) {
                var act = block.getFieldValue('ACTION') || 'open';
                return `await setMechanicalGripperAction('${act}');\n`;
            };

            // 7. <Gripper status is [open v]>
            Blockly.Blocks['arm_mech_gripper_status'] = {
                init: function() {
                    this.appendDummyInput()
                        .appendField("Gripper status is")
                        .appendField(new Blockly.FieldDropdown([
                            ["open", "open"],
                            ["close", "close"]
                        ]), "STATUS");
                    this.setOutput(true, "Boolean");
                    this.setColour('#4C97FF');
                    this.setTooltip("Mengecek apakah gripper saat ini dalam status terbuka atau tertutup");
                }
            };
            Blockly.JavaScript.forBlock['arm_mech_gripper_status'] = function(block) {
                var st = block.getFieldValue('STATUS') || 'open';
                return [`(getGripperStatus() === '${st}')`, Blockly.JavaScript.ORDER_EQUALITY];
            };

            // 8. Mechanical arm select actions [ v ]
            Blockly.Blocks['arm_mech_select_actions'] = {
                init: function() {
                    this.appendDummyInput()
                        .appendField("Mechanical arm select actions")
                        .appendField(new Blockly.FieldDropdown([
                            ["wave", "wave"],
                            ["nod", "nod"],
                            ["pick up", "pick_up"],
                            ["put down", "put_down"],
                            ["dance", "dance"],
                            ["handshake", "handshake"],
                            ["push forward", "push"],
                            ["bow", "bow"],
                            ["reset", "reset"]
                        ]), "ACTION");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                    this.setTooltip("Jalankan gerakan aksi otomatis yang telah diprogram pada robot arm");
                }
            };
            Blockly.JavaScript.forBlock['arm_mech_select_actions'] = function(block) {
                var act = block.getFieldValue('ACTION') || 'wave';
                return `await executeMechanicalArmAction('${act}');\n`;
            };

            // =====================================================================
            // --- TELEMATIK SUDUT PERGERAKAN (Kinematic Angle - Math Learning) ---
            // =====================================================================

            // 1. Hitung Sudut dari Sin (arc-sin / invers sinus)
            Blockly.Blocks['math_angle_from_sin'] = {
                init: function() {
                    this.appendDummyInput().appendField("📐 sudut dari sin⁻¹");
                    this.appendValueInput("VALUE").setCheck("Number");
                    this.setInputsInline(true);
                    this.setOutput(true, "Number");
                    this.setColour('#4C97FF');
                    this.setTooltip("Menghitung sudut (derajat) dari nilai sinus. Input: -1 sampai 1");
                }
            };
            Blockly.JavaScript.forBlock['math_angle_from_sin'] = function(block) {
                var val = Blockly.JavaScript.valueToCode(block, 'VALUE', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                return [`(Math.asin(Math.max(-1, Math.min(1, ${val}))) * 180 / Math.PI)`, Blockly.JavaScript.ORDER_ATOMIC];
            };

            // 2. Hitung Sudut dari Cos (arc-cos / invers kosinus)
            Blockly.Blocks['math_angle_from_cos'] = {
                init: function() {
                    this.appendDummyInput().appendField("📐 sudut dari cos⁻¹");
                    this.appendValueInput("VALUE").setCheck("Number");
                    this.setInputsInline(true);
                    this.setOutput(true, "Number");
                    this.setColour('#4C97FF');
                    this.setTooltip("Menghitung sudut (derajat) dari nilai kosinus. Input: -1 sampai 1");
                }
            };
            Blockly.JavaScript.forBlock['math_angle_from_cos'] = function(block) {
                var val = Blockly.JavaScript.valueToCode(block, 'VALUE', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                return [`(Math.acos(Math.max(-1, Math.min(1, ${val}))) * 180 / Math.PI)`, Blockly.JavaScript.ORDER_ATOMIC];
            };

            // 3. Hitung Sudut dari Tan (arc-tan / invers tangen)
            Blockly.Blocks['math_angle_from_tan'] = {
                init: function() {
                    this.appendDummyInput().appendField("📐 sudut dari tan⁻¹");
                    this.appendValueInput("VALUE").setCheck("Number");
                    this.setInputsInline(true);
                    this.setOutput(true, "Number");
                    this.setColour('#4C97FF');
                    this.setTooltip("Menghitung sudut (derajat) dari nilai tangen");
                }
            };
            Blockly.JavaScript.forBlock['math_angle_from_tan'] = function(block) {
                var val = Blockly.JavaScript.valueToCode(block, 'VALUE', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                return [`(Math.atan(${val}) * 180 / Math.PI)`, Blockly.JavaScript.ORDER_ATOMIC];
            };

            // 4. Hitung sin/cos/tan dari sudut
            Blockly.Blocks['math_trig_of_angle'] = {
                init: function() {
                    this.appendDummyInput().appendField("📐")
                        .appendField(new Blockly.FieldDropdown([
                            ["sin", "sin"], ["cos", "cos"], ["tan", "tan"]
                        ]), "FUNC")
                        .appendField("dari sudut");
                    this.appendValueInput("ANGLE").setCheck("Number");
                    this.appendDummyInput().appendField("°");
                    this.setInputsInline(true);
                    this.setOutput(true, "Number");
                    this.setColour('#4C97FF');
                    this.setTooltip("Menghitung sin/cos/tan dari sudut dalam derajat");
                }
            };
            Blockly.JavaScript.forBlock['math_trig_of_angle'] = function(block) {
                var func = block.getFieldValue('FUNC');
                var angle = Blockly.JavaScript.valueToCode(block, 'ANGLE', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                return [`Math.${func}((${angle}) * Math.PI / 180)`, Blockly.JavaScript.ORDER_ATOMIC];
            };

            // 5. Konversi Derajat ↔ Radian
            Blockly.Blocks['math_deg_rad_convert'] = {
                init: function() {
                    this.appendDummyInput().appendField("📐 konversi")
                        .appendField(new Blockly.FieldDropdown([
                            ["derajat → radian", "DEG_TO_RAD"],
                            ["radian → derajat", "RAD_TO_DEG"]
                        ]), "MODE");
                    this.appendValueInput("VALUE").setCheck("Number");
                    this.setInputsInline(true);
                    this.setOutput(true, "Number");
                    this.setColour('#4C97FF');
                    this.setTooltip("Konversi antara derajat dan radian");
                }
            };
            Blockly.JavaScript.forBlock['math_deg_rad_convert'] = function(block) {
                var mode = block.getFieldValue('MODE');
                var val = Blockly.JavaScript.valueToCode(block, 'VALUE', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                if (mode === 'DEG_TO_RAD') {
                    return [`((${val}) * Math.PI / 180)`, Blockly.JavaScript.ORDER_ATOMIC];
                } else {
                    return [`((${val}) * 180 / Math.PI)`, Blockly.JavaScript.ORDER_ATOMIC];
                }
            };

            // 6. Hitung Sudut antara Dua Titik (atan2)
            Blockly.Blocks['math_angle_between_points'] = {
                init: function() {
                    this.appendDummyInput().appendField("📐 sudut dari titik");
                    this.appendValueInput("X1").setCheck("Number").appendField("x1");
                    this.appendValueInput("Y1").setCheck("Number").appendField("y1");
                    this.appendDummyInput().appendField("ke");
                    this.appendValueInput("X2").setCheck("Number").appendField("x2");
                    this.appendValueInput("Y2").setCheck("Number").appendField("y2");
                    this.setInputsInline(true);
                    this.setOutput(true, "Number");
                    this.setColour('#4C97FF');
                    this.setTooltip("Menghitung sudut (derajat) dari titik (x1,y1) ke (x2,y2) menggunakan atan2");
                }
            };
            Blockly.JavaScript.forBlock['math_angle_between_points'] = function(block) {
                var x1 = Blockly.JavaScript.valueToCode(block, 'X1', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var y1 = Blockly.JavaScript.valueToCode(block, 'Y1', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var x2 = Blockly.JavaScript.valueToCode(block, 'X2', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var y2 = Blockly.JavaScript.valueToCode(block, 'Y2', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                return [`(Math.atan2((${y2}) - (${y1}), (${x2}) - (${x1})) * 180 / Math.PI)`, Blockly.JavaScript.ORDER_ATOMIC];
            };

            // 7. Hitung Jarak antara Dua Titik (Euclidean)
            Blockly.Blocks['math_distance_points'] = {
                init: function() {
                    this.appendDummyInput().appendField("📏 jarak dari");
                    this.appendValueInput("X1").setCheck("Number").appendField("x1");
                    this.appendValueInput("Y1").setCheck("Number").appendField("y1");
                    this.appendDummyInput().appendField("ke");
                    this.appendValueInput("X2").setCheck("Number").appendField("x2");
                    this.appendValueInput("Y2").setCheck("Number").appendField("y2");
                    this.setInputsInline(true);
                    this.setOutput(true, "Number");
                    this.setColour('#4C97FF');
                    this.setTooltip("Menghitung jarak Euclidean antara dua titik √((x2-x1)² + (y2-y1)²)");
                }
            };
            Blockly.JavaScript.forBlock['math_distance_points'] = function(block) {
                var x1 = Blockly.JavaScript.valueToCode(block, 'X1', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var y1 = Blockly.JavaScript.valueToCode(block, 'Y1', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var x2 = Blockly.JavaScript.valueToCode(block, 'X2', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var y2 = Blockly.JavaScript.valueToCode(block, 'Y2', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                return [`Math.sqrt(Math.pow((${x2}) - (${x1}), 2) + Math.pow((${y2}) - (${y1}), 2))`, Blockly.JavaScript.ORDER_ATOMIC];
            };

            // 8. Inverse Kinematics 2-Link (Hitung sudut shoulder & elbow)
            Blockly.Blocks['math_ik_2link'] = {
                init: function() {
                    this.appendDummyInput().appendField("🦾 IK 2-Link: gerakkan ke posisi");
                    this.appendValueInput("TARGET_X").setCheck("Number").appendField("X");
                    this.appendValueInput("TARGET_Y").setCheck("Number").appendField("Y");
                    this.appendValueInput("L1").setCheck("Number").appendField("panjang L1");
                    this.appendValueInput("L2").setCheck("Number").appendField("L2");
                    this.appendValueInput("SPEED").setCheck("Number").appendField("kecepatan");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                    this.setTooltip("Inverse Kinematics 2 segmen: hitung sudut shoulder & elbow dari posisi target (X,Y). L1=panjang lengan atas, L2=panjang lengan bawah");
                }
            };
            Blockly.JavaScript.forBlock['math_ik_2link'] = function(block) {
                var tx = Blockly.JavaScript.valueToCode(block, 'TARGET_X', Blockly.JavaScript.ORDER_ATOMIC) || '10';
                var ty = Blockly.JavaScript.valueToCode(block, 'TARGET_Y', Blockly.JavaScript.ORDER_ATOMIC) || '10';
                var l1 = Blockly.JavaScript.valueToCode(block, 'L1', Blockly.JavaScript.ORDER_ATOMIC) || '10';
                var l2 = Blockly.JavaScript.valueToCode(block, 'L2', Blockly.JavaScript.ORDER_ATOMIC) || '10';
                var speed = Blockly.JavaScript.valueToCode(block, 'SPEED', Blockly.JavaScript.ORDER_ATOMIC) || '50';
                return `await ikMove2Link(${tx}, ${ty}, ${l1}, ${l2}, ${speed});\n`;
            };

            // 9. Pemetaan Sudut (Map angle range)
            Blockly.Blocks['math_map_angle'] = {
                init: function() {
                    this.appendDummyInput().appendField("📐 petakan nilai");
                    this.appendValueInput("VALUE").setCheck("Number");
                    this.appendValueInput("FROM_MIN").setCheck("Number").appendField("dari min");
                    this.appendValueInput("FROM_MAX").setCheck("Number").appendField("max");
                    this.appendValueInput("TO_MIN").setCheck("Number").appendField("ke min");
                    this.appendValueInput("TO_MAX").setCheck("Number").appendField("max");
                    this.setInputsInline(true);
                    this.setOutput(true, "Number");
                    this.setColour('#4C97FF');
                    this.setTooltip("Memetakan nilai dari satu rentang ke rentang lain (linear interpolation). Contoh: petakan sensor 0-1023 ke sudut 0-180°");
                }
            };
            Blockly.JavaScript.forBlock['math_map_angle'] = function(block) {
                var val = Blockly.JavaScript.valueToCode(block, 'VALUE', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var fMin = Blockly.JavaScript.valueToCode(block, 'FROM_MIN', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var fMax = Blockly.JavaScript.valueToCode(block, 'FROM_MAX', Blockly.JavaScript.ORDER_ATOMIC) || '1023';
                var tMin = Blockly.JavaScript.valueToCode(block, 'TO_MIN', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var tMax = Blockly.JavaScript.valueToCode(block, 'TO_MAX', Blockly.JavaScript.ORDER_ATOMIC) || '180';
                return [`mapValue(${val}, ${fMin}, ${fMax}, ${tMin}, ${tMax})`, Blockly.JavaScript.ORDER_ATOMIC];
            };

            // 10. Gerakan Sudut Sinusoidal (Oscillation)
            Blockly.Blocks['math_servo_oscillate'] = {
                init: function() {
                    this.appendDummyInput().appendField("🌊 gerak sinusoidal")
                        .appendField(new Blockly.FieldDropdown([
                            ["Servo 1 (Base)", "1"], ["Servo 2 (Shoulder)", "2"],
                            ["Servo 3 (Elbow)", "3"], ["Servo 4 (Wrist P)", "4"],
                            ["Servo 5 (Wrist R)", "5"], ["Servo 6 (Gripper)", "6"]
                        ]), "SERVO_ID");
                    this.appendValueInput("CENTER").setCheck("Number").appendField("pusat");
                    this.appendValueInput("AMPLITUDE").setCheck("Number").appendField("° amplitudo");
                    this.appendValueInput("CYCLES").setCheck("Number").appendField("° siklus");
                    this.appendValueInput("SPEED").setCheck("Number").appendField("kecepatan");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                    this.setTooltip("Gerakkan servo dalam pola sinusoidal (gelombang sinus). Pusat=sudut tengah, Amplitudo=rentang, Siklus=jumlah gelombang");
                }
            };
            Blockly.JavaScript.forBlock['math_servo_oscillate'] = function(block) {
                var id = block.getFieldValue('SERVO_ID');
                var center = Blockly.JavaScript.valueToCode(block, 'CENTER', Blockly.JavaScript.ORDER_ATOMIC) || '90';
                var amplitude = Blockly.JavaScript.valueToCode(block, 'AMPLITUDE', Blockly.JavaScript.ORDER_ATOMIC) || '45';
                var cycles = Blockly.JavaScript.valueToCode(block, 'CYCLES', Blockly.JavaScript.ORDER_ATOMIC) || '3';
                var speed = Blockly.JavaScript.valueToCode(block, 'SPEED', Blockly.JavaScript.ORDER_ATOMIC) || '50';
                return `await servoOscillate(${id}, ${center}, ${amplitude}, ${cycles}, ${speed});\n`;
            };

            // 11. Batasi Sudut (Clamp angle 0-180)
            Blockly.Blocks['math_clamp_angle'] = {
                init: function() {
                    this.appendDummyInput().appendField("📐 batasi sudut");
                    this.appendValueInput("ANGLE").setCheck("Number");
                    this.appendValueInput("MIN_ANGLE").setCheck("Number").appendField("° min");
                    this.appendValueInput("MAX_ANGLE").setCheck("Number").appendField("° max");
                    this.appendDummyInput().appendField("°");
                    this.setInputsInline(true);
                    this.setOutput(true, "Number");
                    this.setColour('#4C97FF');
                    this.setTooltip("Membatasi sudut dalam rentang minimum dan maksimum");
                }
            };
            Blockly.JavaScript.forBlock['math_clamp_angle'] = function(block) {
                var angle = Blockly.JavaScript.valueToCode(block, 'ANGLE', Blockly.JavaScript.ORDER_ATOMIC) || '90';
                var minA = Blockly.JavaScript.valueToCode(block, 'MIN_ANGLE', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                var maxA = Blockly.JavaScript.valueToCode(block, 'MAX_ANGLE', Blockly.JavaScript.ORDER_ATOMIC) || '180';
                return [`Math.max(${minA}, Math.min(${maxA}, ${angle}))`, Blockly.JavaScript.ORDER_ATOMIC];
            };

            // 12. Gerakan Lingkaran (Circular motion - Base + Shoulder)
            Blockly.Blocks['math_circular_motion'] = {
                init: function() {
                    this.appendDummyInput().appendField("⭕ gerak melingkar");
                    this.appendValueInput("CENTER_S1").setCheck("Number").appendField("pusat Base");
                    this.appendValueInput("CENTER_S2").setCheck("Number").appendField("° pusat Shoulder");
                    this.appendValueInput("RADIUS").setCheck("Number").appendField("° radius");
                    this.appendValueInput("STEPS").setCheck("Number").appendField("° langkah");
                    this.appendValueInput("SPEED").setCheck("Number").appendField("kecepatan");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4C97FF');
                    this.setTooltip("Gerakkan Servo Base dan Shoulder dalam pola lingkaran. Menggunakan sin dan cos untuk gerakan melingkar");
                }
            };
            Blockly.JavaScript.forBlock['math_circular_motion'] = function(block) {
                var c1 = Blockly.JavaScript.valueToCode(block, 'CENTER_S1', Blockly.JavaScript.ORDER_ATOMIC) || '90';
                var c2 = Blockly.JavaScript.valueToCode(block, 'CENTER_S2', Blockly.JavaScript.ORDER_ATOMIC) || '90';
                var r = Blockly.JavaScript.valueToCode(block, 'RADIUS', Blockly.JavaScript.ORDER_ATOMIC) || '30';
                var steps = Blockly.JavaScript.valueToCode(block, 'STEPS', Blockly.JavaScript.ORDER_ATOMIC) || '36';
                var speed = Blockly.JavaScript.valueToCode(block, 'SPEED', Blockly.JavaScript.ORDER_ATOMIC) || '50';
                return `await circularMotion(${c1}, ${c2}, ${r}, ${steps}, ${speed});\n`;
            };

            // --- LOOKS ---
            Blockly.Blocks['looks_print'] = {
                init: function() {
                    this.appendValueInput("MSG").setCheck(null).appendField("print");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#9966FF');
                }
            };
            Blockly.JavaScript.forBlock['looks_print'] = function(block) {
                var m = Blockly.JavaScript.valueToCode(block, 'MSG', Blockly.JavaScript.ORDER_ATOMIC) || '""';
                return `showToast(${m});\n`;
            };

            Blockly.Blocks['looks_set_led'] = {
                init: function() {
                    this.appendDummyInput().appendField("set LED color");
                    this.appendValueInput("COLOR").setCheck("Colour");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#9966FF');
                }
            };
            Blockly.JavaScript.forBlock['looks_set_led'] = function(block) {
                var c = Blockly.JavaScript.valueToCode(block, 'COLOR', Blockly.JavaScript.ORDER_ATOMIC) || '"#00ff00"';
                return `console.log("LED color: " + ${c});\n`;
            };

            // --- SOUND ---
            Blockly.Blocks['sound_beep'] = {
                init: function() {
                    this.appendDummyInput().appendField("🔊 beep freq");
                    this.appendValueInput("FREQ").setCheck("Number");
                    this.appendDummyInput().appendField("Hz dur");
                    this.appendValueInput("DUR").setCheck("Number");
                    this.appendDummyInput().appendField("ms");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#CF63CF');
                }
            };
            Blockly.JavaScript.forBlock['sound_beep'] = function(block) {
                var f = Blockly.JavaScript.valueToCode(block, 'FREQ', Blockly.JavaScript.ORDER_ATOMIC) || '1000';
                var d = Blockly.JavaScript.valueToCode(block, 'DUR', Blockly.JavaScript.ORDER_ATOMIC) || '500';
                return `await playBeep(${f}, ${d});\n`;
            };

            // --- CLONE (Save/Restore Pose) ---
            Blockly.Blocks['clone_save_pose'] = {
                init: function() {
                    this.appendValueInput("NAME").setCheck("String").appendField("📋 save pose as");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4DB6AC');
                }
            };
            Blockly.JavaScript.forBlock['clone_save_pose'] = function(block) {
                var n = Blockly.JavaScript.valueToCode(block, 'NAME', Blockly.JavaScript.ORDER_ATOMIC) || '"pose1"';
                return `savePose(${n});\n`;
            };

            Blockly.Blocks['clone_restore_pose'] = {
                init: function() {
                    this.appendValueInput("NAME").setCheck("String").appendField("📋 restore pose");
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#4DB6AC');
                }
            };
            Blockly.JavaScript.forBlock['clone_restore_pose'] = function(block) {
                var n = Blockly.JavaScript.valueToCode(block, 'NAME', Blockly.JavaScript.ORDER_ATOMIC) || '"pose1"';
                return `restorePose(${n});\n`;
            };

            // --- IMAGE ---
            Blockly.Blocks['image_capture'] = {
                init: function() {
                    this.appendDummyInput().appendField("📷 capture snapshot");
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#EC407A');
                }
            };
            Blockly.JavaScript.forBlock['image_capture'] = function() {
                return `console.log("📷 Snapshot captured at " + new Date().toLocaleTimeString());\nshowToast("📷 Snapshot captured!");\n`;
            };

            // --- PHYSICS ---
            Blockly.Blocks['physics_read_sensor'] = {
                init: function() {
                    this.appendDummyInput().appendField("read sensor pin");
                    this.appendValueInput("PIN").setCheck("Number");
                    this.setInputsInline(true);
                    this.setOutput(true, "Number");
                    this.setColour('#FF5252');
                }
            };
            Blockly.JavaScript.forBlock['physics_read_sensor'] = function(block) {
                var p = Blockly.JavaScript.valueToCode(block, 'PIN', Blockly.JavaScript.ORDER_ATOMIC) || '0';
                return [`readSensor(${p})`, Blockly.JavaScript.ORDER_FUNCTION_CALL];
            };
        }

        // ======================================================================
        // 3. INITIALIZATION
        // ======================================================================
        window.addEventListener('DOMContentLoaded', () => {
            // Build custom sidebar
            buildCategorySidebar();

            // Define blocks
            defineCustomBlocks();

            // Inject Blockly with Zelos (Scratch-style) renderer
            workspace = Blockly.inject('blocklyDiv', {
                toolbox: document.getElementById('toolbox'),
                renderer: 'zelos',
                scrollbars: true,
                trashcan: true,
                zoom: {
                    controls: false,
                    wheel: true,
                    startScale: 0.85,
                    maxScale: 2,
                    minScale: 0.3,
                    scaleSpeed: 1.1,
                },
                grid: {
                    spacing: 25,
                    length: 3,
                    colour: '#e8e8e8',
                    snap: true,
                },
                sounds: false,
            });

            // Sync sidebar active state with Blockly toolbox selection
            workspace.getToolbox().getFlyout().getWorkspace().addChangeListener(() => {
                // Keep sidebar in sync
            });

            // Listen for clicks on blocks to trigger Move to Position modal
            workspace.addChangeListener((e) => {
                if (e.type === Blockly.Events.CLICK || e.type === Blockly.Events.SELECTED) {
                    const block = workspace.getBlockById(e.blockId);
                    if (block) {
                        let target = block;
                        if (target.type === 'math_number') {
                            const p = target.getParent();
                            if (p && p.type === 'arm_mech_move_polar') target = p;
                        }
                        if (target.type === 'arm_mech_move_polar') {
                            openPolarModal(target);
                        }
                    }
                }
                // Automatically hook shadow fields when new blocks are created or changed
                if (e.type === Blockly.Events.BLOCK_CREATE || e.type === Blockly.Events.BLOCK_CHANGE || e.type === Blockly.Events.FINISHED_LOADING) {
                    setTimeout(() => {
                        if (workspace) {
                            workspace.getAllBlocks(false).forEach(b => {
                                if (b.type === 'arm_mech_move_polar') {
                                    attachPolarBlockListeners(b);
                                }
                            });
                        }
                    }, 50);
                }
            });

            // SVG canvas click fallback to ensure 100% click detection
            if (workspace.svgBlockCanvas_) {
                workspace.svgBlockCanvas_.addEventListener('click', (evt) => {
                    let node = evt.target;
                    while (node && node !== workspace.svgBlockCanvas_) {
                        if (node.classList && (node.classList.contains('blocklyDraggable') || node.classList.contains('blocklyEditableText'))) {
                            const blocks = workspace.getAllBlocks(false);
                            for (let b of blocks) {
                                if (b.type === 'arm_mech_move_polar') {
                                    if (b.getSvgRoot() && b.getSvgRoot().contains(node)) {
                                        openPolarModal(b);
                                        return;
                                    }
                                }
                            }
                        }
                        node = node.parentNode;
                    }
                });
            }

            // Initialize Move to Position modal interactions
            initPolarModalInteractions();

            // Resize handler
            const resizeBlockly = () => {
                Blockly.svgResize(workspace);
            };
            window.addEventListener('resize', resizeBlockly);
            resizeBlockly();

            // Auto restore workspace (with one-time upgrade to IK demo starter)
            const DEFAULT_WORKSPACE_VER = 'ik_demo_v3';
            try {
                const ver = localStorage.getItem('polmind_default_ver');
                const saved = localStorage.getItem('polmind_robot_arm_workspace');
                if (ver === DEFAULT_WORKSPACE_VER && saved && saved.trim() !== '') {
                    const xml = Blockly.utils.xml.textToDom(saved);
                    Blockly.Xml.domToWorkspace(xml, workspace);
                }
            } catch (e) {
                console.warn('Auto restore failed:', e);
            }

            if (workspace.getAllBlocks(false).length === 0) {
                const numShadow = (name, val) =>
                    `<value name="${name}"><shadow type="math_number"><field name="NUM">${val}</field></shadow></value>`;
                const chainBlocks = (list) => {
                    if (list.length === 0) return '';
                    const [head, ...rest] = list;
                    const nextXml = rest.length ? `<next>${chainBlocks(rest)}</next>` : '';
                    if (head.body) {
                        return `<block type="${head.type}"${head.attrs || ''}>${head.fields || ''}${head.values || ''}<statement name="SUBSTACK">${chainBlocks(head.body)}</statement>${nextXml}</block>`;
                    }
                    return `<block type="${head.type}"${head.attrs || ''}>${head.fields || ''}${head.values || ''}${nextXml}</block>`;
                };
                const ik6 = (x, y, z, dur = 1000, mode = 'auto', p = 0) => ({
                    type: 'arm_ik_6dof_xyz',
                    fields: `<field name="PITCH_MODE">${mode}</field>`,
                    values: numShadow('X', x) + numShadow('Y', y) + numShadow('Z', z) + numShadow('P', p) + numShadow('TIME', dur)
                });
                const polar = (r, h, th, time = 600) => ({
                    type: 'arm_mech_move_polar',
                    values: numShadow('R', r) + numShadow('H', h) + numShadow('THETA', th) + numShadow('TIME', time)
                });
                const action = (act) => ({
                    type: 'arm_mech_select_actions',
                    fields: `<field name="ACTION">${act}</field>`
                });
                const wait = (sec) => ({
                    type: 'control_wait',
                    values: numShadow('DURATION', sec)
                });
                const grip = (act) => ({
                    type: 'arm_mech_gripper_action',
                    fields: `<field name="ACTION">${act}</field>`
                });
                const reset = () => ({ type: 'arm_mech_reset' });

                const demoProgram = [
                    // Babak 1: Startup & Sapaan (HOME + Gripper + Preset Wave)
                    { type: 'event_whenflagclicked', attrs: ' x="60" y="40"' },
                    reset(),
                    grip('open'),
                    wait(0.3),
                    action('wave'),
                    // Babak 2: Wide 81° Figure-8 Radar Sweep pakai IK 6-DOF XYZ (r ≈ 200 mm, Z = 150-170 mm)
                    {
                        type: 'control_repeat',
                        values: numShadow('TIMES', 2),
                        body: [
                            ik6(-130, 152, 160, 1200),
                            ik6(0, 200, 170, 1000),
                            ik6(130, 152, 160, 1200),
                            ik6(0, 200, 150, 1000)
                        ]
                    },
                    // Babak 3: Pick & Place Kiri -> Kanan (IK 6-DOF XYZ + Gripper)
                    ik6(-90, 178, 170, 1000),
                    ik6(-90, 178, 150, 1000),
                    grip('close'),
                    wait(0.2),
                    ik6(-90, 178, 170, 1000),
                    ik6(90, 178, 170, 1200),
                    ik6(90, 178, 150, 1000),
                    grip('open'),
                    wait(0.2),
                    // Babak 4: Sweeping Polar (R, H, θ) + Salute Penutup -> HOME
                    polar(20, 16, 30, 600),
                    polar(20, 16, -30, 600),
                    polar(20, 17, 0, 600),
                    grip('close'),
                    grip('open'),
                    reset()
                ];

                const defaultXml = `<xml xmlns="https://developers.google.com/blockly/xml">${chainBlocks(demoProgram)}</xml>`;
                try {
                    const xml = Blockly.utils.xml.textToDom(defaultXml);
                    Blockly.Xml.domToWorkspace(xml, workspace);
                    localStorage.setItem('polmind_default_ver', DEFAULT_WORKSPACE_VER);
                } catch(e) {
                    console.error('Error inserting default starter blocks:', e);
                }
            }

            // Auto-save to localStorage on workspace changes
            workspace.addChangeListener((e) => {
                if (e.isUiEvent) return;
                try {
                    const dom = Blockly.Xml.workspaceToDom(workspace);
                    const text = Blockly.Xml.domToText(dom);
                    localStorage.setItem('polmind_robot_arm_workspace', text);
                } catch(err) {}
            });

            // Initial rendering of the 2D stage robotic arm
            updateStageArm();

            // Select first category on load and refresh Blockly layout
            const firstCat = document.querySelector('.cat-item');
            if (firstCat) firstCat.click();
            setTimeout(() => {
                if (workspace) Blockly.svgResize(workspace);
                updateWorkspaceBlockBadge();
            }, 50);
        });

        // ======================================================================
        // 4. RUNTIME FUNCTIONS & 2D STAGE ARM VISUALIZER
        // ======================================================================
        let _timerStart = performance.now();
        let _answer = '';
        let currentGripperStatus = 'open';

        // Draw / animate the live 2D robot arm on the right stage panel
        function updateStageArm() {
            const svg = document.getElementById('stageArmSvg');
            if (!svg) return;

            // Get current angles from UI (titik 0 kalibrasi: 70, 10, 170, 45, 17, 0)
            const getAngle = (id, def) => {
                const el = document.getElementById(`stat-${id}`);
                return el ? parseInt(el.innerText) || def : def;
            };

            const s1 = getAngle(1, 70); // Base (titik 0 = 70)
            const s2 = getAngle(2, 10); // Shoulder (titik 0 = 10)
            const s3 = getAngle(3, 170); // Elbow (titik 0 = 170)
            const s4 = getAngle(4, 45); // Wrist Pitch (titik 0 = 45)
            const s6 = getAngle(6, 0); // Gripper (titik 0 = 0)

            // Base coordinates
            const baseShift = ((s1 - 70) / 70) * 16;
            const x0 = 140 + baseShift;
            const y0 = 142;

            // Link lengths (in SVG pixels)
            const L1 = 48;
            const L2 = 42;
            const L3 = 24;

            // Angle transformations for side perspective
            // Shoulder: s2 = 10 at home (folded/upright ~ -80deg)
            const phi1 = ((-80 + (s2 - 10) * 0.75) * Math.PI / 180);
            const ex = x0 + L1 * Math.cos(phi1);
            const ey = y0 + L1 * Math.sin(phi1);

            // Elbow: s3 = 170 at home (folded), motion is inverted
            const phi2 = phi1 + ((170 - s3) * 0.9 * Math.PI / 180);
            const wx = ex + L2 * Math.cos(phi2);
            const wy = ey + L2 * Math.sin(phi2);

            // Wrist / Gripper
            const phi3 = phi2 + ((s4 - 45) * 0.7 * Math.PI / 180);
            const gx = wx + L3 * Math.cos(phi3);
            const gy = wy + L3 * Math.sin(phi3);

            // Gripper jaws spread (s6 <= 25 is open)
            const isOpen = s6 <= 25;
            const jawSpread = isOpen ? 10 : 3;
            const perpAngle = phi3 + Math.PI / 2;
            const jaw1X = gx + jawSpread * Math.cos(perpAngle);
            const jaw1Y = gy + jawSpread * Math.sin(perpAngle);
            const jaw2X = gx - jawSpread * Math.cos(perpAngle);
            const jaw2Y = gy - jawSpread * Math.sin(perpAngle);

            // Parallel stabilizing rod offset
            const perp1 = phi1 - Math.PI / 2;
            const rodDist = 9;
            const rod1X = x0 + rodDist * Math.cos(perp1);
            const rod1Y = y0 + rodDist * Math.sin(perp1);
            const rod2X = ex + rodDist * Math.cos(perp1);
            const rod2Y = ey + rodDist * Math.sin(perp1);

            svg.innerHTML = `
                <!-- Ground Grid Shadow -->
                <ellipse cx="140" cy="166" rx="72" ry="6" fill="rgba(0,0,0,0.10)" />
                <line x1="20" y1="166" x2="260" y2="166" stroke="#e2e8f0" stroke-dasharray="4 4" stroke-width="1.2" />

                <!-- 4-SERVO ROBOT ARM (IMAGE #2 STYLE) -->
                <!-- Base Flat Black Mounting Plate -->
                <rect x="85" y="157" width="110" height="8" rx="3" fill="#182030" stroke="#334155" stroke-width="1.2" />
                <circle cx="95" cy="161" r="2" fill="#94a3b8" />
                <circle cx="185" cy="161" r="2" fill="#94a3b8" />
                <rect x="162" y="159" width="12" height="3" rx="1" fill="#0f172a" />

                <!-- TITIK 1 / SERVO 1: Base Turntable with Red Digital Servo & 4 Brass Standoffs -->
                <!-- Brass Standoffs -->
                <rect x="${x0-20}" y="137" width="4.5" height="20" fill="#eab308" stroke="#b45309" stroke-width="0.6" />
                <rect x="${x0-14}" y="137" width="3.5" height="20" fill="#ca8a04" />
                <!-- Red Base Digital Servo (TIANKONGRC 20KG) -->
                <rect x="${x0-10}" y="138" width="20" height="19" rx="1.5" fill="#dc2626" stroke="#991b1b" stroke-width="0.8" />
                <rect x="${x0-10}" y="138" width="20" height="4.5" fill="#0f172a" />
                <rect x="${x0-10}" y="152.5" width="20" height="4.5" fill="#0f172a" />
                <rect x="${x0-8}" y="143" width="16" height="8.5" fill="#ef4444" />
                <!-- Brass Standoffs Right -->
                <rect x="${x0+10.5}" y="137" width="3.5" height="20" fill="#ca8a04" />
                <rect x="${x0+15.5}" y="137" width="4.5" height="20" fill="#eab308" stroke="#b45309" stroke-width="0.6" />

                <!-- Black Circular Turntable Bearing Plate -->
                <rect x="${x0-26}" y="132" width="52" height="6" rx="1.5" fill="#1e293b" stroke="#475569" stroke-width="1" />
                <ellipse cx="${x0}" cy="132" rx="26" ry="2.5" fill="#2c3a54" stroke="#64748b" stroke-width="0.6" />

                <!-- TITIK 2 / SERVO 2: Shoulder Bracket & Red Servo (Image 2) -->
                <rect x="${x0-14}" y="112" width="28" height="23" rx="2.5" fill="#182030" stroke="#334155" stroke-width="1.2" />
                <!-- Red Digital Servo Body -->
                <rect x="${x0-11}" y="114" width="22" height="19" rx="2" fill="#dc2626" stroke="#991b1b" stroke-width="0.8" />
                <rect x="${x0-8}" y="118" width="16" height="11" fill="#ef4444" />
                <!-- Black Servo Horn with screws -->
                <circle cx="${x0}" cy="${y0}" r="9" fill="#0f172a" stroke="#475569" stroke-width="1.2" />
                <circle cx="${x0}" cy="${y0}" r="3" fill="#334155" stroke="#94a3b8" stroke-width="0.8" />
                <circle cx="${x0}" cy="${y0}" r="1" fill="#cbd5e1" />

                <!-- PARALLEL STABILIZER CYLINDER ROD (Thick Polished Silver Rod - Image 2) -->
                <circle cx="${rod1X}" cy="${rod1Y}" r="3.8" fill="#cbd5e1" stroke="#475569" stroke-width="1" />
                <circle cx="${rod2X}" cy="${rod2Y}" r="3.8" fill="#cbd5e1" stroke="#475569" stroke-width="1" />
                <line x1="${rod1X}" y1="${rod1Y}" x2="${rod2X}" y2="${rod2Y}" stroke="#94a3b8" stroke-width="4.5" stroke-linecap="round" />
                <line x1="${rod1X}" y1="${rod1Y}" x2="${rod2X}" y2="${rod2Y}" stroke="#f8fafc" stroke-width="2" stroke-linecap="round" />

                <!-- MAIN UPPER ARM BEAM: Black Aluminum Dual U-Channel (Image 2) -->
                <line x1="${x0}" y1="${y0}" x2="${ex}" y2="${ey}" stroke="#182030" stroke-width="15" stroke-linecap="round" />
                <line x1="${x0}" y1="${y0}" x2="${ex}" y2="${ey}" stroke="#334155" stroke-width="9" stroke-linecap="round" />
                <line x1="${x0}" y1="${y0}" x2="${ex}" y2="${ey}" stroke="#0f172a" stroke-width="3" stroke-dasharray="6 5" stroke-linecap="round" />

                <!-- TITIK 3 / SERVO 3: Elbow Bracket & Red Digital Servo (Image 2) -->
                <rect x="${ex-11}" y="${ey-11}" width="22" height="22" rx="2.5" fill="#182030" stroke="#475569" stroke-width="1.2" />
                <!-- Red Digital Servo Body -->
                <rect x="${ex-8}" y="${ey-8}" width="16" height="16" rx="1.5" fill="#dc2626" stroke="#991b1b" stroke-width="0.8" />
                <rect x="${ex-5}" y="${ey-5}" width="10" height="10" fill="#ef4444" />
                <!-- Center Pivot Bearing & Bolt -->
                <circle cx="${ex}" cy="${ey}" r="6.5" fill="#0f172a" stroke="#64748b" stroke-width="1" />
                <circle cx="${ex}" cy="${ey}" r="2.2" fill="#cbd5e1" stroke="#334155" stroke-width="0.6" />

                <!-- FOREARM LINK: Black Aluminum Channel (Elbow -> Wrist) -->
                <line x1="${ex}" y1="${ey}" x2="${wx}" y2="${wy}" stroke="#182030" stroke-width="12" stroke-linecap="round" />
                <line x1="${ex}" y1="${ey}" x2="${wx}" y2="${wy}" stroke="#334155" stroke-width="7" stroke-linecap="round" />
                <line x1="${ex}" y1="${ey}" x2="${wx}" y2="${wy}" stroke="#0f172a" stroke-width="2.5" stroke-dasharray="5 4" stroke-linecap="round" />

                <!-- TITIK 4 & 5: Dual-Servo Wrist (Servo 4 Pitch + Servo 5 Roll) -->
                <g transform="rotate(${phi3 * 180 / Math.PI}, ${wx}, ${wy})">
                    <!-- S4 (Wrist Pitch) -->
                    <rect x="${wx-15}" y="${wy-8}" width="16" height="16" rx="2" fill="#182030" stroke="#334155" stroke-width="1" />
                    <rect x="${wx-13}" y="${wy-6}" width="12" height="12" rx="1.5" fill="#dc2626" stroke="#991b1b" stroke-width="0.8" />
                    <text x="${wx-7}" y="${wy+3}" fill="#ffffff" font-size="4" font-family="'Inter', sans-serif" font-weight="900" text-anchor="middle">S4</text>
                    <!-- Silver Disc Horn -->
                    <circle cx="${wx+1}" cy="${wy}" r="5" fill="#cbd5e1" stroke="#475569" stroke-width="1" />
                    <!-- S5 (Wrist Roll) -->
                    <rect x="${wx+1}" y="${wy-6}" width="14" height="12" rx="1.5" fill="#dc2626" stroke="#991b1b" stroke-width="0.8" />
                    <rect x="${wx+1}" y="${wy-6}" width="2.5" height="12" fill="#0f172a" />
                    <rect x="${wx+12.5}" y="${wy-6}" width="2.5" height="12" fill="#0f172a" />
                    <text x="${wx+8}" y="${wy+3}" fill="#ffffff" font-size="4" font-family="'Inter', sans-serif" font-weight="900" text-anchor="middle">S5</text>
                    <circle cx="${wx+16}" cy="${wy}" r="2.5" fill="#cbd5e1" stroke="#475569" stroke-width="0.8" />
                </g>

                <!-- Mechanical Gripper Claws (Joint 4 / End Effector) -->
                <line x1="${wx}" y1="${wy}" x2="${gx}" y2="${gy}" stroke="#334155" stroke-width="4.5" stroke-linecap="round" />
                <!-- Jaw 1 -->
                <line x1="${gx}" y1="${gy}" x2="${jaw1X}" y2="${jaw1Y}" stroke="#182030" stroke-width="3.2" stroke-linecap="round" />
                <line x1="${jaw1X}" y1="${jaw1Y}" x2="${jaw1X + 10 * Math.cos(phi3)}" y2="${jaw1Y + 10 * Math.sin(phi3)}" stroke="#f59e0b" stroke-width="2.4" stroke-linecap="round" />
                <!-- Jaw 2 -->
                <line x1="${gx}" y1="${gy}" x2="${jaw2X}" y2="${jaw2Y}" stroke="#182030" stroke-width="3.2" stroke-linecap="round" />
                <line x1="${jaw2X}" y1="${jaw2Y}" x2="${jaw2X + 10 * Math.cos(phi3)}" y2="${jaw2Y + 10 * Math.sin(phi3)}" stroke="#f59e0b" stroke-width="2.4" stroke-linecap="round" />

                <!-- Gripper Tip Center Glow -->
                <circle cx="${gx + 6 * Math.cos(phi3)}" cy="${gy + 6 * Math.sin(phi3)}" r="3" fill="#ff6b35" />
            `;
        }

        // Smooth simultaneous animation of multiple servos over a duration
        async function animateServosSimultaneous(targets, durationMs = 400, runId = currentRunId) {
            const startAngles = {};
            const defZeros = { 1: 70, 2: 10, 3: 170, 4: 45, 5: 17, 6: 0 };
            for (let id in targets) {
                const el = document.getElementById(`stat-${id}`);
                const parsed = el ? parseInt(el.innerText, 10) : NaN;
                startAngles[id] = Number.isNaN(parsed) ? defZeros[id] : parsed;
            }

            if (durationMs <= 0) {
                if (isRunning && runId === currentRunId) {
                    for (let id in targets) {
                        updateServoUI(id, targets[id]);
                    }
                    updateStageArm();
                }
                return;
            }

            const startTime = performance.now();
            const dur = Math.max(80, durationMs);

            while (performance.now() - startTime < dur && isRunning && runId === currentRunId) {
                const elapsed = performance.now() - startTime;
                const progress = Math.min(1, elapsed / dur);
                // S-curve smooth easing (same as Arduino easeInOutCosine)
                const factor = 0.5 * (1.0 - Math.cos(progress * Math.PI));

                for (let id in targets) {
                    const current = Math.round(startAngles[id] + (targets[id] - startAngles[id]) * factor);
                    updateServoUI(id, current);
                }
                updateStageArm();
                await new Promise(r => setTimeout(r, 20));
            }

            // Only snap to final target angles if not stopped/cancelled midway
            if (isRunning && runId === currentRunId) {
                for (let id in targets) {
                    updateServoUI(id, targets[id]);
                }
                updateStageArm();
            }
        }

        // Interruptible wait function - immediately breaks if isRunning becomes false
        async function waitSec(sec) {
            const runId = currentRunId;
            const end = performance.now() + (sec || 0) * 1000;
            while (performance.now() < end && isRunning && runId === currentRunId) {
                await new Promise(r => setTimeout(r, 30));
            }
        }

        // Map millisecond duration to ESP32 speed table (1-10)
        function msToSpeed(ms) {
            let bestSp = 8;
            let minDiff = Infinity;
            for (let sp = 1; sp <= 10; sp++) {
                let diff = Math.abs(ESP_DURATION_TABLE[sp] - ms);
                if (diff < minDiff) {
                    minDiff = diff;
                    bestSp = sp;
                }
            }
            return bestSp;
        }

        // Shared helper: sync robotState, animate 2D stage, and wait for ESP32 DONE
        async function executeRobotMotion(targets, durationMs, espSpeed) {
            const runId = currentRunId;
            if (!isRunning || runId !== currentRunId) return;

            const keys = ['x', 'b', 's', 'e', 'wp', 'wr', 'g'];
            for (const idStr in targets) {
                const id = Number(idStr);
                if (id >= 1 && id <= 6) {
                    const angle = Math.max(0, Math.min(180, Math.round(targets[idStr])));
                    targets[idStr] = angle;
                    robotState[keys[id]] = angle;
                    if (id === 6) {
                        currentGripperStatus = angle <= 50 ? 'open' : 'close';
                    }
                }
            }

            const sp = Math.max(1, Math.min(10, Math.round(espSpeed || 7)));
            robotState.sp = sp;
            robotState.hold = 0;

            const espDuration = ESP_DURATION_TABLE[sp];
            const isConnected = serialPort && connectionState === 'connected';
            const animDur = (isConnected && robotProtocol === 'legacy') ? espDuration : durationMs;

            if (isConnected && robotProtocol === 'ik') {
                const targetKeys = Object.keys(targets);
                if (targetKeys.length === 1 && targetKeys[0] === '6') {
                    const gCmd = targets[6] > 40 ? 'G1' : 'G0';
                    const gAngle = gCmd === 'G1' ? 80 : 0;
                    currentGripperStatus = gCmd === 'G1' ? 'close' : 'open';
                    robotState.g = gAngle;
                    const animPromise = animateServosSimultaneous({ 6: gAngle }, 300, runId);
                    await Promise.all([animPromise, sendIKCommand(gCmd, 3500)]);
                    return;
                }
                if (!warnedLegacyBlockInIK) {
                    warnedLegacyBlockInIK = true;
                    serialLog('INFO', 'Blok sudut servo hanya simulasi 2D di firmware IK. Pakai Move IK / Polar / Reset / Gripper.');
                    showToast('ℹ️ Firmware IK hanya mendukung XYZ, HOME, dan G0/G1 (blok sudut disimulasikan saja).');
                }
                await animateServosSimultaneous(targets, durationMs, runId);
                return;
            }

            const animPromise = animateServosSimultaneous(targets, animDur, runId);

            if (isConnected) {
                const serialPromise = new Promise((resolve) => {
                    awaitingMovingAck = true;
                    serialDoneResolver = resolve;
                    setTimeout(() => {
                        if (serialDoneResolver === resolve) {
                            serialDoneResolver = null;
                            awaitingMovingAck = false;
                            resolve();
                        }
                    }, Math.max(1500, espDuration + 800));
                });
                await sendSerialCommand();
                await Promise.all([animPromise, serialPromise]);
            } else {
                await animPromise;
            }
        }

        function updateServoUI(id, angle) {
            const el = document.getElementById(`stat-${id}`);
            if (el) {
                el.innerText = `${angle}°`;
                el.style.color = '#0fbd8c';
                el.parentElement.style.borderColor = '#0fbd8c';
                setTimeout(() => {
                    el.style.color = '#333';
                    el.parentElement.style.borderColor = '#eaedf2';
                }, 300);
            }
            updateStageArm();
        }

        async function updateServo(id, angle) {
            if (!isRunning || id < 1 || id > 6) return;
            angle = Math.max(0, Math.min(180, Math.round(angle)));
            await executeRobotMotion({ [id]: angle }, 350, 7);
        }

        async function smoothServo(id, target, speed) {
            if (!isRunning || id < 1 || id > 6) return;
            target = Math.max(0, Math.min(180, Math.round(target)));
            const spVal = Math.max(1, Math.min(100, Number(speed) || 50));
            const espSpeed = Math.max(1, Math.min(10, Math.ceil((spVal / 100) * 10)));
            const duration = espSpeed === 10 ? 0 : Math.max(120, Math.round((100 - spVal) * 16 + 200));
            await executeRobotMotion({ [id]: target }, duration, espSpeed);
        }

        async function moveAllServos(s1, s2, s3, s4, s5, s6, speed = 50) {
            if (!isRunning) return;
            const clamp = (v) => Math.max(0, Math.min(180, Math.round(Number(v) || 0)));
            const targets = {
                1: clamp(s1),
                2: clamp(s2),
                3: clamp(s3),
                4: clamp(s4),
                5: clamp(s5),
                6: clamp(s6)
            };
            const spVal = Math.max(1, Math.min(100, Number(speed) || 50));
            const espSpeed = Math.max(1, Math.min(10, Math.ceil((spVal / 100) * 10)));
            const duration = espSpeed === 10 ? 0 : Math.max(120, Math.round((100 - spVal) * 16 + 200));
            await executeRobotMotion(targets, duration, espSpeed);
        }

        function savePose(name) {
            const pose = {};
            for (let i = 1; i <= 6; i++) {
                const el = document.getElementById(`stat-${i}`);
                pose[i] = parseInt(el.innerText) || 90;
            }
            savedPoses[name] = pose;
            showToast(`📋 Pose "${name}" saved`);
        }

        function restorePose(name) {
            const pose = savedPoses[name];
            if (pose) {
                for (let id in pose) {
                    updateServo(parseInt(id), pose[id]);
                }
                showToast(`📋 Pose "${name}" restored`);
            } else {
                showToast(`⚠️ Pose "${name}" not found`);
            }
        }

        function readSensor(pin) {
            return Math.floor(Math.random() * 1024);
        }

        // ======================================================================
        // TELEMATIK SUDUT - Runtime Functions (Kinematic Math)
        // ======================================================================

        // Map a value from one range to another (linear interpolation)
        function mapValue(val, fromMin, fromMax, toMin, toMax) {
            return toMin + (val - fromMin) * (toMax - toMin) / (fromMax - fromMin);
        }

        // Inverse Kinematics for 2-link arm (shoulder + elbow)
        async function ikMove2Link(tx, ty, l1, l2, speed) {
            const dist = Math.sqrt(tx * tx + ty * ty);
            const maxReach = l1 + l2;
            const minReach = Math.abs(l1 - l2);

            if (dist > maxReach || dist < minReach) {
                showToast(`⚠️ IK: Posisi (${tx}, ${ty}) di luar jangkauan!`);
                // Clamp to maximum reach
                const scale = (maxReach * 0.99) / dist;
                tx *= scale;
                ty *= scale;
            }

            const d = Math.sqrt(tx * tx + ty * ty);
            // Law of cosines for elbow angle
            let cosElbow = (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2);
            cosElbow = Math.max(-1, Math.min(1, cosElbow));
            const elbowAngle = Math.acos(cosElbow);

            // Shoulder angle
            const alpha = Math.atan2(ty, tx);
            let cosBeta = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
            cosBeta = Math.max(-1, Math.min(1, cosBeta));
            const beta = Math.acos(cosBeta);
            const shoulderAngle = alpha + beta;

            // Convert to degrees and map to servo range (0-180)
            const shoulderDeg = Math.max(0, Math.min(180, Math.round(shoulderAngle * 180 / Math.PI)));
            const elbowDeg = Math.max(0, Math.min(180, Math.round(elbowAngle * 180 / Math.PI)));

            showToast(`📐 IK: Shoulder=${shoulderDeg}° Elbow=${elbowDeg}°`);

            await smoothServo(2, shoulderDeg, speed);  // Servo 2 = Shoulder
            await smoothServo(3, elbowDeg, speed);     // Servo 3 = Elbow
        }

        // Sinusoidal oscillation for a servo
        async function servoOscillate(servoId, center, amplitude, cycles, speed) {
            const totalSteps = cycles * 36; // 36 steps per cycle (every 10 degrees)
            const delay = Math.max(10, 150 - speed * 1.4);

            for (let step = 0; step <= totalSteps && isRunning; step++) {
                const t = (step / 36) * 2 * Math.PI; // angle in radians
                const angle = Math.round(center + amplitude * Math.sin(t));
                const clampedAngle = Math.max(0, Math.min(180, angle));
                await updateServo(servoId, clampedAngle);
                await new Promise(r => setTimeout(r, delay));
            }
        }

        // Circular motion using Base and Shoulder
        async function circularMotion(centerS1, centerS2, radius, steps, speed) {
            const delay = Math.max(10, 150 - speed * 1.4);

            for (let step = 0; step <= steps && isRunning; step++) {
                const t = (step / steps) * 2 * Math.PI;
                const s1Angle = Math.round(centerS1 + radius * Math.cos(t));
                const s2Angle = Math.round(centerS2 + radius * Math.sin(t));

                const clampedS1 = Math.max(0, Math.min(180, s1Angle));
                const clampedS2 = Math.max(0, Math.min(180, s2Angle));

                await updateServo(1, clampedS1); // Base
                await updateServo(2, clampedS2); // Shoulder
                await new Promise(r => setTimeout(r, delay));
            }
        }

        async function playBeep(freq, dur) {
            try {
                const ctx = new (window.AudioContext || window.webkitAudioContext)();
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.frequency.value = freq;
                gain.gain.value = 0.3;
                osc.start();
                await new Promise(r => setTimeout(r, dur));
                osc.stop();
                ctx.close();
            } catch(e) {
                console.log('Audio not supported');
            }
        }

        function showToast(msg) {
            const toast = document.getElementById('toast');
            toast.textContent = msg;
            toast.classList.add('show');
            setTimeout(() => toast.classList.remove('show'), 2500);
            if (typeof appLog === 'function') {
                const text = String(msg);
                const level = (text.includes('❌') || text.includes('ERROR')) ? 'ERR'
                    : (text.includes('⚠️') || text.includes('🛑')) ? 'WARN'
                    : (text.includes('✅')) ? 'OK' : 'INFO';
                appLog(level, text);
            }
        }

        // ======================================================================
        // 5. CODE EXECUTION & EMERGENCY STOP
        // ======================================================================

        // Emergency Stop: immediately freezes hardware and cancels any pending operation
        async function emergencyStopHardware() {
            const angles = [];
            const defZeros = [70, 10, 170, 45, 17, 0];
            for (let i = 1; i <= 6; i++) {
                const el = document.getElementById(`stat-${i}`);
                const parsed = el ? parseInt(el.innerText, 10) : NaN;
                angles.push(Number.isNaN(parsed) ? defZeros[i-1] : parsed);
            }
            robotState.b = angles[0];
            robotState.s = angles[1];
            robotState.e = angles[2];
            robotState.wp = angles[3];
            robotState.wr = angles[4];
            robotState.g = angles[5];
            robotState.sp = 10; // Maximum speed = instantaneous in firmware (moveDurationMs = 0 -> isMoving = false)
            robotState.hold = 0;

            if (serialPort && connectionState === 'connected') {
                if (robotProtocol === 'ik') {
                    serialLog('INFO', 'Run dihentikan (firmware IK tidak punya perintah emergency stop).');
                } else {
                    try {
                        await sendSerialCommand();
                    } catch(e) {
                        console.error("Emergency stop serial error:", e);
                    }
                }
            }
        }

        let currentHighlightedBlockId = null;

        function clearBlockHighlight() {
            if (currentHighlightedBlockId && workspace) {
                const prev = workspace.getBlockById(currentHighlightedBlockId);
                if (prev && prev.getSvgRoot()) {
                    prev.getSvgRoot().classList.remove('block-running');
                }
            }
            currentHighlightedBlockId = null;
            document.querySelectorAll('.blocklySvg .block-running').forEach(el => {
                el.classList.remove('block-running');
            });
        }

        function highlightBlock(id) {
            clearBlockHighlight();
            if (!id || !workspace || !isRunning) return;
            const block = workspace.getBlockById(id);
            if (block && block.getSvgRoot()) {
                block.getSvgRoot().classList.add('block-running');
                currentHighlightedBlockId = id;
            }
        }

        async function stopCode() {
            currentRunId++;
            isRunning = false;
            awaitingMovingAck = false;
            clearBlockHighlight();

            // Immediately unblock any pending serial await promise
            if (serialDoneResolver) {
                const res = serialDoneResolver;
                serialDoneResolver = null;
                res();
            }

            // Immediately send stop/freeze command to the hardware
            await emergencyStopHardware();

            showToast("🛑 Semua gerakan robot dihentikan!");
        }

        // ======================================================================
        // MECHANICAL ARM RUNTIME FUNCTIONS
        // ======================================================================

        async function mechanicalArmReset() {
            if (!isRunning) return;
            showToast("🦾 Mechanical arm reset ke HOME...");
            if (serialPort && connectionState === 'connected' && robotProtocol === 'ik') {
                const targets = { 1: 90, 2: 10, 3: 170, 4: 45, 5: 17, 6: 0 };
                await Promise.all([
                    animateServosSimultaneous(targets, 900, currentRunId),
                    sendIKCommand('HOME', 5000)
                ]);
                return;
            }
            const targets = { 1: 70, 2: 10, 3: 170, 4: 45, 5: 17, 6: 0 };
            await executeRobotMotion(targets, 450, 8);
        }

        async function moveIKPercent(xp, yp, zp, pitch = null, durationMs = null) {
            if (!isRunning) return;
            const clampPct = (v, min, max) => {
                const n = Number(v);
                return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : 0;
            };
            const xPct = clampPct(xp, -100, 100);
            const yPct = clampPct(yp, 0, 100);
            const zPct = clampPct(zp, -100, 100);
            const xMm = Math.round((xPct / 100) * IK_PERCENT_MAX.x);
            const yMm = Math.round((yPct / 100) * IK_PERCENT_MAX.y);
            const zMm = Math.round((zPct / 100) * IK_PERCENT_MAX.z);
            showToast(`📊 IK ${xPct}%, ${yPct}%, ${zPct}% → X${xMm} Y${yMm} Z${zMm}`);
            await moveIK(xMm, yMm, zMm, pitch, durationMs);
        }

        async function moveIK(x, y, z, pitch = null, durationMs = null) {
            if (!isRunning) return;
            const round1 = (v) => {
                const n = Number(v);
                return Number.isFinite(n) ? Math.round(n) : 0;
            };
            const xi = round1(x);
            const yi = round1(y);
            const zi = round1(z);
            const hasPitch = pitch !== null && pitch !== undefined && pitch !== '' && Number.isFinite(Number(pitch));
            const cmd = hasPitch ? `X${xi} Y${yi} Z${zi} P${round1(pitch)}` : `X${xi} Y${yi} Z${zi}`;
            const durNum = Number(durationMs);
            const targetDurMs = (durationMs !== null && durationMs !== undefined && Number.isFinite(durNum) && durNum > 0)
                ? Math.round(durNum)
                : null;

            showToast(`🦾 IK → ${cmd}`);

            if (serialPort && connectionState === 'connected' && robotProtocol === 'ik') {
                const t0 = performance.now();
                await sendIKCommand(cmd, Math.max(6000, (targetDurMs || 0) + 3000));
                if (targetDurMs && isRunning) {
                    const remainMs = targetDurMs - (performance.now() - t0);
                    if (remainMs > 20) {
                        await waitSec(remainMs / 1000);
                    }
                }
                return;
            }

            // Offline / legacy preview using polar kinematics approximation
            const rCm = Math.sqrt(xi * xi + yi * yi) / 10;
            const hCm = zi / 10;
            const thDeg = Math.atan2(xi, yi) * 180 / Math.PI;
            const kin = calculatePolarKinematics(rCm, hCm, thDeg);
            const targets = { 1: kin.s1, 2: kin.s2, 3: kin.s3, 4: kin.s4, 5: kin.s5 };
            const simDur = targetDurMs || 800;
            if (serialPort && connectionState === 'connected') {
                await executeRobotMotion(targets, simDur, msToSpeed(simDur));
            } else {
                await animateServosSimultaneous(targets, simDur, currentRunId);
            }
        }

        async function setMechanicalArmAxes(j1, j2, j3, timeMs = 400) {
            if (!isRunning) return;
            j1 = parseFloat(j1) || 0;
            j2 = parseFloat(j2) || 0;
            j3 = parseFloat(j3) || 0;

            let b, s, e;
            if (j1 === 0 && j2 === 0 && j3 === 0) {
                b = 70;
                s = 10;
                e = 170;
            } else {
                // Joint 1: Base (titik 0 = 70)
                b = (j1 >= 45 && j1 <= 180) ? j1 : (70 + j1);
                // Joint 2: Shoulder (titik 0 = 10)
                s = (j2 > 60 && j2 <= 180) ? j2 : (10 + j2);
                // Joint 3: Elbow (titik 0 = 170, gerakan terbalik)
                e = (j3 >= 100 && j3 <= 180) ? j3 : (170 - j3);
            }

            b = Math.max(0, Math.min(180, Math.round(b)));
            s = Math.max(0, Math.min(180, Math.round(s)));
            e = Math.max(0, Math.min(180, Math.round(e)));

            showToast(`🦾 Axis: B=${b}° S=${s}° E=${e}°`);

            const targets = { 1: b, 2: s, 3: e };
            await executeRobotMotion(targets, timeMs, msToSpeed(timeMs));
        }

        async function setMechanicalArmSingleAxis(joint, angle, timeMs = 400) {
            if (!isRunning) return;
            joint = parseInt(joint) || 1;
            angle = parseFloat(angle) || 0;

            let targetAngle;
            // Titik 0: Base=70, Shoulder=10, Elbow=170, WristP=45, WristR=17, Gripper=0
            switch(joint) {
                case 1:
                    targetAngle = (angle >= 45 && angle <= 180) ? angle : (70 + angle);
                    break;
                case 2:
                    targetAngle = (angle > 60 && angle <= 180) ? angle : (10 + angle);
                    break;
                case 3:
                    // Elbow terbalik dari 170
                    targetAngle = (angle >= 100 && angle <= 180) ? angle : (170 - angle);
                    break;
                case 4:
                    targetAngle = (angle > 60 && angle <= 180) ? angle : (45 + angle);
                    break;
                case 5:
                    targetAngle = (angle > 45 && angle <= 180) ? angle : (17 + angle);
                    break;
                case 6:
                    targetAngle = angle;
                    break;
                default:
                    targetAngle = angle;
            }

            targetAngle = Math.max(0, Math.min(180, Math.round(targetAngle)));
            if (joint >= 1 && joint <= 6) {
                showToast(`🦾 Joint ${joint} → ${targetAngle}°`);
                await executeRobotMotion({ [joint]: targetAngle }, timeMs, msToSpeed(timeMs));
                if (joint === 6) {
                    currentGripperStatus = targetAngle <= 25 ? 'open' : 'close';
                }
            }
        }

        // Calibrated 2-Link Kinematics Model specifically tuned for 4-Servo Physical Arm:
        // Titik 0 (Home): Base=70, Shoulder=10, Elbow=170, WristP=45
        // Conveyor Reach (R:20, H:-7): Base=70, Shoulder=~117-120, Elbow=60, WristP=45
        function calculatePolarKinematics(r, h, theta) {
            const l1 = 10.5; // Upper arm length (cm)
            const l2 = 13.5; // Forearm + Gripper reach length (cm)
            let targetR = Math.max(5, parseFloat(r) || 24);
            let targetH = parseFloat(h) || 0;

            const maxReach = (l1 + l2) * 0.99; // 23.76 cm
            const dist = Math.sqrt(targetR * targetR + targetH * targetH);
            if (dist > maxReach) {
                const scale = maxReach / dist;
                targetR *= scale;
                targetH *= scale;
            }

            const d = Math.sqrt(targetR * targetR + targetH * targetH);
            const alpha = Math.atan2(targetH, targetR);

            let cosBeta = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
            cosBeta = Math.max(-1, Math.min(1, cosBeta));
            const beta = Math.acos(cosBeta);

            let cosGamma = (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2);
            cosGamma = Math.max(-1, Math.min(1, cosGamma));
            const gamma = Math.acos(cosGamma); // Interior angle in radians

            const shoulderElevationDeg = (alpha + beta) * 180 / Math.PI;
            const forwardTiltDeg = 90 - shoulderElevationDeg;

            // Servo 1: Base (titik 0 = 70°)
            const s1 = Math.max(0, Math.min(180, Math.round(70 + (parseFloat(theta) || 0))));

            // Servo 2: Shoulder (titik 0 = 10°, condong maju ke conveyor = ~117°-120°)
            const s2 = Math.max(0, Math.min(180, Math.round(10 + Math.max(0, forwardTiltDeg) * 1.38)));

            // Servo 3: Elbow (titik 0 = 170° saat terlipat, membuka ke conveyor = 60°, lurus = ~20°-30°)
            const gammaDeg = gamma * 180 / Math.PI;
            const unfold = Math.max(0, (gammaDeg - 25) * 1.12);
            const s3 = Math.max(0, Math.min(180, Math.round(170 - unfold)));

            // Servo 4: Wrist Pitch (titik 0 = 45°)
            const s4 = 45;

            // Servo 5: Wrist Roll (titik 0 = 17°)
            const s5 = 17;

            return { s1, s2, s3, s4, s5, targetR, targetH, d, shoulderElevationDeg, forwardTiltDeg, gammaDeg, l1, l2 };
        }

        async function moveMechanicalArmPolar(r, h, theta, timeMs = 600) {
            if (!isRunning) return;

            if (serialPort && connectionState === 'connected' && robotProtocol === 'ik') {
                const rMm = (parseFloat(r) || 0) * 10;
                const hMm = (parseFloat(h) || 0) * 10;
                const thRad = (parseFloat(theta) || 0) * Math.PI / 180;
                const xMm = Math.round(rMm * Math.sin(thRad));
                const yMm = Math.round(rMm * Math.cos(thRad));
                const zMm = Math.round(hMm);
                await moveIK(xMm, yMm, zMm, null);
                return;
            }

            const kin = calculatePolarKinematics(r, h, theta);
            const baseAngle = kin.s1;
            const shoulderAngle = kin.s2;
            const elbowAngle = kin.s3;
            const wristPitchAngle = kin.s4;
            const wristRollAngle = kin.s5;

            showToast(`🦾 Polar: R=${r} H=${h} θ=${theta}° → S1=${baseAngle}° S2=${shoulderAngle}° S3=${elbowAngle}° S4=${wristPitchAngle}° S5=${wristRollAngle}°`);

            const targets = { 1: baseAngle, 2: shoulderAngle, 3: elbowAngle, 4: wristPitchAngle, 5: wristRollAngle };
            await executeRobotMotion(targets, timeMs, msToSpeed(timeMs));
        }

        async function setMechanicalGripperAngle(angle) {
            if (!isRunning) return;
            angle = Math.max(0, Math.min(180, Math.round(parseFloat(angle) || 0)));
            const isClose = angle > 40;
            currentGripperStatus = isClose ? 'close' : 'open';
            if (serialPort && connectionState === 'connected' && robotProtocol === 'ik') {
                const gCmd = isClose ? 'G1' : 'G0';
                const gAng = isClose ? 80 : 0;
                robotState.g = gAng;
                await Promise.all([
                    animateServosSimultaneous({ 6: gAng }, 350, currentRunId),
                    sendIKCommand(gCmd, 3500)
                ]);
                return;
            }
            await updateServo(6, angle);
        }

        async function setMechanicalGripperAction(action) {
            if (!isRunning) return;
            currentGripperStatus = action;
            if (serialPort && connectionState === 'connected' && robotProtocol === 'ik') {
                const gCmd = action === 'close' ? 'G1' : 'G0';
                const gAng = action === 'close' ? 80 : 0;
                robotState.g = gAng;
                await Promise.all([
                    animateServosSimultaneous({ 6: gAng }, 350, currentRunId),
                    sendIKCommand(gCmd, 3500)
                ]);
                return;
            }
            const angle = action === 'open' ? 0 : 80;
            await updateServo(6, angle);
        }

        function getGripperStatus() {
            return currentGripperStatus || 'open';
        }

        async function executeMechanicalArmAction(action) {
            if (!isRunning) return;
            showToast(`🦾 Action: ${action}...`);

            if (serialPort && connectionState === 'connected' && robotProtocol === 'ik') {
                switch (action) {
                    case 'wave':
                        for (let i = 0; i < 2 && isRunning; i++) {
                            await moveIK(-60, 180, 160, null);
                            if (!isRunning) break;
                            await moveIK(60, 180, 160, null);
                        }
                        if (isRunning) await moveIK(0, 200, 150, null);
                        return;
                    case 'nod':
                        for (let i = 0; i < 2 && isRunning; i++) {
                            await moveIK(0, 180, 190, null);
                            if (!isRunning) break;
                            await moveIK(0, 180, 120, null);
                        }
                        if (isRunning) await moveIK(0, 200, 150, null);
                        return;
                    case 'pick_up':
                        await setMechanicalGripperAction('open');
                        if (!isRunning) break;
                        await moveIK(0, 180, 100, -45);
                        if (!isRunning) break;
                        await waitSec(0.3);
                        await setMechanicalGripperAction('close');
                        if (!isRunning) break;
                        await waitSec(0.3);
                        await moveIK(0, 200, 150, null);
                        return;
                    case 'put_down':
                        await moveIK(0, 180, 100, -45);
                        if (!isRunning) break;
                        await waitSec(0.3);
                        await setMechanicalGripperAction('open');
                        if (!isRunning) break;
                        await waitSec(0.3);
                        await moveIK(0, 200, 150, null);
                        return;
                    case 'dance':
                        for (let i = 0; i < 2 && isRunning; i++) {
                            await moveIK(-60, 180, 140, null);
                            if (!isRunning) break;
                            await moveIK(60, 180, 180, null);
                        }
                        if (isRunning) await mechanicalArmReset();
                        return;
                    case 'handshake':
                        await moveIK(0, 200, 150, null);
                        if (!isRunning) break;
                        for (let i = 0; i < 2 && isRunning; i++) {
                            await moveIK(0, 200, 130, null);
                            if (!isRunning) break;
                            await moveIK(0, 200, 170, null);
                        }
                        if (isRunning) await mechanicalArmReset();
                        return;
                    case 'push':
                        await moveIK(0, 160, 150, null);
                        if (!isRunning) break;
                        await moveIK(0, 200, 150, null);
                        if (!isRunning) break;
                        await mechanicalArmReset();
                        return;
                    case 'bow':
                        await moveIK(0, 190, 110, -45);
                        if (!isRunning) break;
                        await waitSec(0.8);
                        if (isRunning) await mechanicalArmReset();
                        return;
                    case 'reset':
                    default:
                        await mechanicalArmReset();
                        return;
                }
            }

            switch (action) {
                case 'wave':
                    for (let i = 0; i < 2 && isRunning; i++) {
                        await smoothServo(1, 60, 60);
                        if (!isRunning) break;
                        await smoothServo(1, 120, 60);
                    }
                    if (isRunning) await smoothServo(1, 90, 50);
                    break;

                case 'nod':
                    for (let i = 0; i < 2 && isRunning; i++) {
                        await smoothServo(2, 70, 60);
                        if (!isRunning) break;
                        await smoothServo(2, 110, 60);
                    }
                    if (isRunning) await smoothServo(2, 90, 50);
                    break;

                case 'pick_up':
                    await setMechanicalGripperAction('open');
                    if (!isRunning) break;
                    await smoothServo(2, 120, 50); // Lower shoulder
                    if (!isRunning) break;
                    await smoothServo(3, 70, 50);  // Lower elbow
                    if (!isRunning) break;
                    await waitSec(0.3);
                    await setMechanicalGripperAction('close');
                    if (!isRunning) break;
                    await waitSec(0.3);
                    await smoothServo(2, 90, 50); // Raise shoulder
                    if (!isRunning) break;
                    await smoothServo(3, 90, 50); // Raise elbow
                    break;

                case 'put_down':
                    await smoothServo(2, 120, 50); // Lower
                    if (!isRunning) break;
                    await smoothServo(3, 70, 50);
                    if (!isRunning) break;
                    await waitSec(0.3);
                    await setMechanicalGripperAction('open');
                    if (!isRunning) break;
                    await waitSec(0.3);
                    await smoothServo(2, 90, 50); // Raise back
                    if (!isRunning) break;
                    await smoothServo(3, 90, 50);
                    break;

                case 'dance':
                    for (let i = 0; i < 2 && isRunning; i++) {
                        await smoothServo(1, 70, 70);
                        if (!isRunning) break;
                        await smoothServo(3, 110, 70);
                        if (!isRunning) break;
                        await smoothServo(1, 110, 70);
                        if (!isRunning) break;
                        await smoothServo(3, 70, 70);
                    }
                    if (isRunning) await goHomeSmooth(50);
                    break;

                case 'handshake':
                    await smoothServo(2, 110, 50);
                    if (!isRunning) break;
                    await smoothServo(3, 75, 50);
                    if (!isRunning) break;
                    for (let i = 0; i < 3 && isRunning; i++) {
                        await smoothServo(4, 70, 70);
                        if (!isRunning) break;
                        await smoothServo(4, 110, 70);
                    }
                    if (isRunning) await goHomeSmooth(40);
                    break;

                case 'push':
                    await smoothServo(2, 120, 70);
                    if (!isRunning) break;
                    await smoothServo(3, 60, 70);
                    if (!isRunning) break;
                    await waitSec(0.3);
                    await smoothServo(2, 90, 50);
                    if (!isRunning) break;
                    await smoothServo(3, 90, 50);
                    break;

                case 'bow':
                    await smoothServo(2, 130, 40);
                    if (!isRunning) break;
                    await waitSec(1.0);
                    if (isRunning) await smoothServo(2, 90, 40);
                    break;

                case 'reset':
                default:
                    await mechanicalArmReset();
                    break;
            }
        }

        async function goHomeSmooth(speed = 30) {
            if (!isRunning) return;
            const spVal = Math.max(1, Math.min(100, Number(speed) || 30));
            const espSpeed = Math.max(1, Math.min(10, Math.ceil((spVal / 100) * 10)));
            const duration = espSpeed === 10 ? 0 : Math.max(150, Math.round((100 - spVal) * 16 + 200));
            const targets = { 1: 70, 2: 10, 3: 170, 4: 45, 5: 17, 6: 0 };
            await executeRobotMotion(targets, duration, espSpeed);
        }

        async function runCode() {
            if (isRunning) {
                showToast("⚠️ Program sedang berjalan...");
                return;
            }

            if (!workspace) return;
            const myRunId = ++currentRunId;
            try {
                // Inject highlightBlock() before every executing statement block
                Blockly.JavaScript.STATEMENT_PREFIX = 'if (!getIsRunning()) return;\nhighlightBlock(%1);\n';
                Blockly.JavaScript.addReservedWords('highlightBlock');
                var code = Blockly.JavaScript.workspaceToCode(workspace);
                Blockly.JavaScript.STATEMENT_PREFIX = null;
                console.log("GENERATED CODE:\n" + code);
                
                if (!code || code.trim() === '') {
                    showToast("⚠️ Workspace kosong atau susun blok terlebih dahulu!");
                    return;
                }

                isRunning = true;
                awaitingMovingAck = false;
                warnedLegacyBlockInIK = false;
                clearBlockHighlight();
                if (serialPort && connectionState === 'connected') {
                    showToast(`🚀 Menjalankan pada Robot ARM (${robotProtocol.toUpperCase()} / USB)...`);
                } else {
                    showToast("▶️ Menjalankan program (Mode Simulasi)...");
                }
                
                const getIsRunning = () => isRunning && myRunId === currentRunId;
                const runHighlight = (id) => {
                    if (isRunning && myRunId === currentRunId) highlightBlock(id);
                };
                const evalCode = new Function(
                    'updateServo', 'smoothServo', 'moveAllServos', 'goHomeSmooth', 'getIsRunning', 'highlightBlock', 'showToast',
                    'savePose', 'restorePose', 'readSensor', 'playBeep',
                    'mapValue', 'ikMove2Link', 'servoOscillate', 'circularMotion',
                    'mechanicalArmReset', 'moveIK', 'moveIKPercent', 'setMechanicalArmAxes', 'setMechanicalArmSingleAxis',
                    'moveMechanicalArmPolar', 'setMechanicalGripperAngle', 'setMechanicalGripperAction',
                    'getGripperStatus', 'executeMechanicalArmAction', 'waitSec',
                    '_timerStart', '_answer',
                    `return (async () => { try { ${code} } catch(e) { console.error("Code Error:", e); alert("Error eksekusi blok: " + e.message); } })();`
                );
                await evalCode(
                    updateServo, smoothServo, moveAllServos, goHomeSmooth, getIsRunning, runHighlight, showToast,
                    savePose, restorePose, readSensor, playBeep,
                    mapValue, ikMove2Link, servoOscillate, circularMotion,
                    mechanicalArmReset, moveIK, moveIKPercent, setMechanicalArmAxes, setMechanicalArmSingleAxis,
                    moveMechanicalArmPolar, setMechanicalGripperAngle, setMechanicalGripperAction,
                    getGripperStatus, executeMechanicalArmAction, waitSec,
                    _timerStart, _answer
                );
                if (isRunning && myRunId === currentRunId) {
                    showToast("✅ Program selesai dijalankan!");
                }
            } catch (e) {
                Blockly.JavaScript.STATEMENT_PREFIX = null;
                console.error("Run error:", e);
                alert("❌ Error saat membuat/menjalankan blok: " + e.message);
                showToast("❌ Error eksekusi blok.");
            } finally {
                Blockly.JavaScript.STATEMENT_PREFIX = null;
                if (myRunId === currentRunId) {
                    isRunning = false;
                    awaitingMovingAck = false;
                    clearBlockHighlight();
                    if (serialDoneResolver) {
                        const res = serialDoneResolver;
                        serialDoneResolver = null;
                        res();
                    }
                }
            }
        }

        // ======================================================================
        // 6. SAVE / LOAD WORKSPACE
        // ======================================================================
        function saveWorkspace() {
            document.getElementById('saveModal').classList.add('show');
        }

        function closeSaveModal() {
            document.getElementById('saveModal').classList.remove('show');
        }

        async function confirmSaveLocal() {
            if (!workspace) return;
            const workName = document.getElementById('saveWorkName').value || 'project';
            const xml = Blockly.Xml.workspaceToDom(workspace);
            const text = Blockly.Xml.domToText(xml);
            
            try {
                // Try to use the modern File System Access API to show a "Save As" dialog
                if (window.showSaveFilePicker) {
                    const handle = await window.showSaveFilePicker({
                        suggestedName: workName + '.ucdx',
                        types: [{
                            description: 'POLMIND Project File',
                            accept: {'text/xml': ['.ucdx', '.xml']},
                        }],
                    });
                    const writable = await handle.createWritable();
                    await writable.write(text);
                    await writable.close();
                    
                    showToast("💾 Workspace saved to computer!");
                } else {
                    // Fallback for browsers that don't support showSaveFilePicker
                    const blob = new Blob([text], { type: 'text/xml' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = workName + '.ucdx';
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                    
                    showToast("💾 Workspace downloaded to computer!");
                }
            } catch (err) {
                if (err.name !== 'AbortError') {
                    console.error("Save failed:", err);
                    showToast("❌ Save failed: " + err.message);
                }
                // User cancelled the dialog, do nothing
            }
            
            // Still save to localStorage as a backup
            localStorage.setItem('polmind_workspace', text); 
            closeSaveModal();
        }

        function loadWorkspace() {
            if (!workspace) return;
            // Clear the value so the same file can be selected again if needed
            const fileLoader = document.getElementById('fileLoader');
            if(fileLoader) {
                fileLoader.value = "";
                fileLoader.click();
            } else {
                showToast("❌ Error: Elemen file loader tidak ditemukan.");
            }
        }

        function handleFileSelect(event) {
            const file = event.target.files[0];
            if (!file) return;
            
            const reader = new FileReader();
            reader.onload = function(e) {
                try {
                    const fileText = e.target.result;
                    workspace.clear();
                    const xml = Blockly.Xml.textToDom(fileText);
                    Blockly.Xml.domToWorkspace(xml, workspace);
                    showToast("📂 Workspace loaded from computer!");
                } catch (err) {
                    console.error("Parse failed:", err);
                    showToast("❌ Failed to parse project file.");
                }
            };
            reader.onerror = function() {
                showToast("❌ Failed to read file.");
            };
            reader.readAsText(file);
        }
        
        function newWorkspace() {
            if (confirm("Are you sure you want to create a new project? All unsaved changes will be lost.")) {
                workspace.clear();
                showToast("📄 New project created!");
            }
        }

        // Dropdown toggle
        document.getElementById("projectDropdownBtn").onclick = function() {
            document.getElementById("projectDropdown").classList.toggle("show");
        }

        // Close dropdown when clicking outside
        window.onclick = function(event) {
            if (!event.target.matches('.dropbtn')) {
                var dropdowns = document.getElementsByClassName("dropdown-content");
                for (var i = 0; i < dropdowns.length; i++) {
                    var openDropdown = dropdowns[i];
                    if (openDropdown.classList.contains('show')) {
                        openDropdown.classList.remove('show');
                    }
                }
            }
        }

        // ======================================================================
        // 6.1 MOVE TO POSITION (POLAR KINEMATICS) MODAL & VISUALIZER
        // ======================================================================
        let activePolarBlock = null;
        let isDraggingSide = false;
        let isDraggingTop = false;

        function attachPolarBlockListeners(block) {
            if (!block || block.type !== 'arm_mech_move_polar') return;
            ['R', 'H', 'THETA', 'TIME'].forEach(inputName => {
                const target = block.getInputTargetBlock(inputName);
                if (target) {
                    const field = target.getField('NUM');
                    if (field && !field._polarHooked) {
                        field._polarHooked = true;
                        field.showEditor_ = function() {
                            openPolarModal(block);
                        };
                    }
                }
            });
        }

        function openPolarModal(block) {
            activePolarBlock = block;
            let rVal = 24, hVal = 0, thetaVal = 0, timeVal = 600;

            if (block) {
                const rBlock = block.getInputTargetBlock('R');
                if (rBlock && rBlock.getFieldValue('NUM') !== null) {
                    rVal = parseFloat(rBlock.getFieldValue('NUM')) || 24;
                } else if (block.getFieldValue('R') !== null) {
                    rVal = parseFloat(block.getFieldValue('R')) || 24;
                }

                const hBlock = block.getInputTargetBlock('H');
                if (hBlock && hBlock.getFieldValue('NUM') !== null) {
                    hVal = parseFloat(hBlock.getFieldValue('NUM')) || 0;
                } else if (block.getFieldValue('H') !== null) {
                    hVal = parseFloat(block.getFieldValue('H')) || 0;
                }

                const thBlock = block.getInputTargetBlock('THETA');
                if (thBlock && thBlock.getFieldValue('NUM') !== null) {
                    thetaVal = parseFloat(thBlock.getFieldValue('NUM')) || 0;
                } else if (block.getFieldValue('THETA') !== null) {
                    thetaVal = parseFloat(block.getFieldValue('THETA')) || 0;
                }

                const timeBlock = block.getInputTargetBlock('TIME');
                if (timeBlock && timeBlock.getFieldValue('NUM') !== null) {
                    timeVal = parseFloat(timeBlock.getFieldValue('NUM')) || 600;
                } else if (block.getFieldValue('TIME') !== null) {
                    timeVal = parseFloat(block.getFieldValue('TIME')) || 600;
                }
            }

            document.getElementById('polarInputR').value = rVal;
            document.getElementById('polarInputH').value = hVal;
            document.getElementById('polarInputTheta').value = thetaVal;
            document.getElementById('polarInputTime').value = timeVal;

            renderPolarSideView(rVal, hVal);
            renderPolarTopView(thetaVal);

            const modal = document.getElementById('polarModal');
            if (modal) modal.classList.add('show');
        }

        function closePolarModal() {
            const modal = document.getElementById('polarModal');
            if (modal) modal.classList.remove('show');
            activePolarBlock = null;
        }

        function confirmPolarModal() {
            if (activePolarBlock) {
                const newR = Math.round(parseFloat(document.getElementById('polarInputR').value) || 24);
                const newH = Math.round(parseFloat(document.getElementById('polarInputH').value) || 0);
                const newTh = Math.round(parseFloat(document.getElementById('polarInputTheta').value) || 0);
                const newTime = Math.round(parseFloat(document.getElementById('polarInputTime').value) || 600);

                const rBlock = activePolarBlock.getInputTargetBlock('R');
                if (rBlock && rBlock.getField('NUM')) rBlock.setFieldValue(String(newR), 'NUM');
                else if (activePolarBlock.getField('R')) activePolarBlock.setFieldValue(String(newR), 'R');

                const hBlock = activePolarBlock.getInputTargetBlock('H');
                if (hBlock && hBlock.getField('NUM')) hBlock.setFieldValue(String(newH), 'NUM');
                else if (activePolarBlock.getField('H')) activePolarBlock.setFieldValue(String(newH), 'H');

                const thBlock = activePolarBlock.getInputTargetBlock('THETA');
                if (thBlock && thBlock.getField('NUM')) thBlock.setFieldValue(String(newTh), 'NUM');
                else if (activePolarBlock.getField('THETA')) activePolarBlock.setFieldValue(String(newTh), 'THETA');

                const timeBlock = activePolarBlock.getInputTargetBlock('TIME');
                if (timeBlock && timeBlock.getField('NUM')) timeBlock.setFieldValue(String(newTime), 'NUM');
                else if (activePolarBlock.getField('TIME')) activePolarBlock.setFieldValue(String(newTime), 'TIME');

                showToast(`📍 Posisi diatur: R=${newR} H=${newH} θ=${newTh}°`);
            }
            closePolarModal();
        }

        // --- Render Side View (R vs H) - 6-DOF Industrial Robot Arm ---
        function renderPolarSideView(r, h) {
            const svg = document.getElementById('polarSideSvg');
            if (!svg) return;

            const x0 = 110; // Shoulder pivot X
            const y0 = 150; // Shoulder pivot Y
            const scale = 5.2; // px per cm
            const L1 = 10.5 * scale; // ~54.6px Upper arm (calibrated to physical robot)
            const L2 = 13.5 * scale; // ~70.2px Forearm + Gripper (calibrated to physical robot)

            // Update live calculated servo angles in modal header
            const thInput = document.getElementById('polarInputTheta');
            const thVal = thInput ? parseFloat(thInput.value) || 0 : 0;
            const kin = calculatePolarKinematics(r, h, thVal);
            const chip1 = document.getElementById('polarPreviewS1');
            const chip2 = document.getElementById('polarPreviewS2');
            const chip3 = document.getElementById('polarPreviewS3');
            const chip4 = document.getElementById('polarPreviewS4');
            const chip5 = document.getElementById('polarPreviewS5');
            if (chip1) chip1.innerText = `${kin.s1}°`;
            if (chip2) chip2.innerText = `${kin.s2}°`;
            if (chip3) chip3.innerText = `${kin.s3}°`;
            if (chip4) chip4.innerText = `${kin.s4}°`;
            if (chip5) chip5.innerText = `${kin.s5}°`;

            // Target coordinates
            let targetX = x0 + r * scale;
            let targetY = y0 - h * scale;

            // 2-Link Inverse Kinematics
            let dx = targetX - x0;
            let dy = targetY - y0;
            let dist = Math.sqrt(dx * dx + dy * dy);
            const maxReach = L1 + L2;
            const minReach = 5 * scale;

            if (dist > maxReach * 0.999) {
                dist = maxReach * 0.999;
                const angle = Math.atan2(dy, dx);
                targetX = x0 + dist * Math.cos(angle);
                targetY = y0 + dist * Math.sin(angle);
                dx = targetX - x0;
                dy = targetY - y0;
            } else if (dist < minReach) {
                dist = minReach;
            }

            let cosElbow = (L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2);
            cosElbow = Math.max(-1, Math.min(1, cosElbow));
            const elbowAngle = Math.acos(cosElbow);

            const alpha = Math.atan2(dy, dx);
            let cosBeta = (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist);
            cosBeta = Math.max(-1, Math.min(1, cosBeta));
            const beta = Math.acos(cosBeta);

            // Natural elbow-up posture
            const shoulderAngle = alpha - beta;
            const elbowX = x0 + L1 * Math.cos(shoulderAngle);
            const elbowY = y0 + L1 * Math.sin(shoulderAngle);

            // Parallel stabilizing linkage rod (silver aluminum rod as on physical robot)
            const uAngle = Math.atan2(elbowY - y0, elbowX - x0);
            const perpU = uAngle - Math.PI / 2;
            const rodDist = 11;
            const rod1X = x0 + rodDist * Math.cos(perpU);
            const rod1Y = y0 + rodDist * Math.sin(perpU);
            const rod2X = elbowX + rodDist * Math.cos(perpU);
            const rod2Y = elbowY + rodDist * Math.sin(perpU);

            // Forearm angle & wrist orientation
            const foreAngle = Math.atan2(targetY - elbowY, targetX - elbowX);
            const perpFore = foreAngle + Math.PI / 2;

            // Gripper claw geometry
            const jawSpread = 10;
            const jawBase1X = targetX + 5 * Math.cos(foreAngle) + jawSpread * Math.cos(perpFore);
            const jawBase1Y = targetY + 5 * Math.sin(foreAngle) + jawSpread * Math.sin(perpFore);
            const jawBase2X = targetX + 5 * Math.cos(foreAngle) - jawSpread * Math.cos(perpFore);
            const jawBase2Y = targetY + 5 * Math.sin(foreAngle) - jawSpread * Math.sin(perpFore);

            const jawTip1X = jawBase1X + 17 * Math.cos(foreAngle - 0.22);
            const jawTip1Y = jawBase1Y + 17 * Math.sin(foreAngle - 0.22);
            const jawTip2X = jawBase2X + 17 * Math.cos(foreAngle + 0.22);
            const jawTip2Y = jawBase2Y + 17 * Math.sin(foreAngle + 0.22);

            // Build Orange Reach Arc Path (annular sector from ~ -35deg to +105deg)
            const rMin = 6 * scale;
            const rMax = 24 * scale;
            const aStart = -35 * Math.PI / 180;
            const aEnd = 105 * Math.PI / 180;

            const p1 = `${x0 + rMin * Math.cos(aStart)},${y0 - rMin * Math.sin(aStart)}`;
            const p2 = `${x0 + rMax * Math.cos(aStart)},${y0 - rMax * Math.sin(aStart)}`;
            const p3 = `${x0 + rMax * Math.cos(aEnd)},${y0 - rMax * Math.sin(aEnd)}`;
            const p4 = `${x0 + rMin * Math.cos(aEnd)},${y0 - rMin * Math.sin(aEnd)}`;

            const arcPath = `M ${p1} L ${p2} A ${rMax} ${rMax} 0 0,0 ${p3} L ${p4} A ${rMin} ${rMin} 0 0,1 ${p1} Z`;

            svg.innerHTML = `
                <!-- Coordinate Axes -->
                <line x1="20" y1="${y0}" x2="400" y2="${y0}" stroke="#b8c2d8" stroke-dasharray="3 3" stroke-width="1.2" />
                <line x1="${x0}" y1="218" x2="${x0}" y2="22" stroke="#b8c2d8" stroke-dasharray="3 3" stroke-width="1.2" />
                <polygon points="${x0-4},24 ${x0},16 ${x0+4},24" fill="#64748b" />
                <text x="${x0+8}" y="18" fill="#64748b" font-weight="700" font-size="13" font-family="'Inter', sans-serif">H</text>

                <!-- Reach Envelope Arc (Orange Crescent) -->
                <path d="${arcPath}" fill="rgba(255, 140, 0, 0.18)" stroke="rgba(255, 140, 0, 0.50)" stroke-dasharray="4 2" stroke-width="1.5" />

                <!-- 4-SERVO ROBOT ARM AS IN IMAGE #2 -->
                <g id="robotBaseSide">
                    <!-- Ground Shadow -->
                    <ellipse cx="${x0+8}" cy="209" rx="78" ry="6" fill="rgba(0,0,0,0.14)" />

                    <!-- Flat Black Aluminum Mounting Base Plate (Image 2) -->
                    <rect x="${x0-64}" y="198" width="144" height="10" rx="4" fill="#182030" stroke="#334155" stroke-width="1.6" />
                    <!-- Left rounded end mounting hole -->
                    <circle cx="${x0-52}" cy="203" r="2.8" fill="#94a3b8" stroke="#475569" stroke-width="0.8" />
                    <!-- Right extension mounting holes and pass-through slots (matching photo) -->
                    <circle cx="${x0+68}" cy="203" r="2.8" fill="#94a3b8" stroke="#475569" stroke-width="0.8" />
                    <rect x="${x0+24}" y="200.5" width="14" height="4.5" rx="1.5" fill="#0b1120" />
                    <rect x="${x0+44}" y="200.5" width="16" height="4.5" rx="1.5" fill="#0b1120" />

                    <!-- TITIK 1 / SERVO 1: Base Turntable & Red Digital Servo (TIANKONGRC 20KG) -->
                    <!-- 4 Golden Brass Standoff Hex Pillars (Image 2) -->
                    <!-- Brass Standoff 1 (Outer Left) -->
                    <rect x="${x0-26}" y="171" width="6" height="27" fill="#eab308" stroke="#a16207" stroke-width="0.8" />
                    <line x1="${x0-24}" y1="171" x2="${x0-24}" y2="198" stroke="#fef08a" stroke-width="1.4" />
                    <!-- Brass Standoff 2 (Inner Left) -->
                    <rect x="${x0-18}" y="171" width="5" height="27" fill="#ca8a04" stroke="#854d0e" stroke-width="0.8" />
                    
                    <!-- Base Red Digital Servo Casing (Servo 1) Centered Between Brass Pillars -->
                    <rect x="${x0-12}" y="172" width="24" height="26" rx="2" fill="#dc2626" stroke="#991b1b" stroke-width="1" />
                    <rect x="${x0-12}" y="172" width="24" height="6" fill="#0f172a" /> <!-- Black top cap -->
                    <rect x="${x0-12}" y="192" width="24" height="6" fill="#0f172a" /> <!-- Black bottom cap -->
                    <!-- Red Servo Aluminum Middle Heatsink & Label (TIANKONGRC 20KG) -->
                    <rect x="${x0-10}" y="178" width="20" height="14" fill="#ef4444" />
                    <line x1="${x0-9}" y1="180" x2="${x0+9}" y2="180" stroke="#b91c1c" stroke-width="0.8" />
                    <line x1="${x0-9}" y1="189" x2="${x0+9}" y2="189" stroke="#b91c1c" stroke-width="0.8" />
                    <text x="${x0}" y="186" fill="#ffffff" font-size="4.5" font-family="'Inter', sans-serif" font-weight="900" text-anchor="middle" letter-spacing="0.2">TIANKONGRC</text>
                    <text x="${x0}" y="190.5" fill="#fef08a" font-size="4" font-family="'Inter', sans-serif" font-weight="800" text-anchor="middle">20KG</text>
                    <!-- Servo wires with yellow connector tag -->
                    <path d="M ${x0+12} 185 Q ${x0+24} 187 ${x0+28} 196" fill="none" stroke="#ef4444" stroke-width="1.5" />
                    <path d="M ${x0+12} 187 Q ${x0+24} 189 ${x0+28} 198" fill="none" stroke="#0f172a" stroke-width="1.5" />
                    <rect x="${x0+26}" y="193" width="7" height="6" rx="1" fill="#eab308" stroke="#a16207" stroke-width="0.6" />

                    <!-- Brass Standoff 3 (Inner Right) -->
                    <rect x="${x0+13}" y="171" width="5" height="27" fill="#ca8a04" stroke="#854d0e" stroke-width="0.8" />
                    <!-- Brass Standoff 4 (Outer Right) -->
                    <rect x="${x0+20}" y="171" width="6" height="27" fill="#eab308" stroke="#a16207" stroke-width="0.8" />
                    <line x1="${x0+22}" y1="171" x2="${x0+22}" y2="198" stroke="#fef08a" stroke-width="1.4" />

                    <!-- Black Circular Turntable Bearing Disc (Image 2) -->
                    <rect x="${x0-34}" y="164" width="68" height="8" rx="2" fill="#1e293b" stroke="#475569" stroke-width="1.4" />
                    <ellipse cx="${x0}" cy="164" rx="34" ry="4" fill="#2c3a54" stroke="#64748b" stroke-width="0.8" />
                    <circle cx="${x0-22}" cy="165" r="1.6" fill="#94a3b8" />
                    <circle cx="${x0+22}" cy="165" r="1.6" fill="#94a3b8" />

                    <!-- TITIK 2 / SERVO 2: Shoulder U-Bracket & Red Digital Servo (Image 2) -->
                    <!-- Black Aluminum Shoulder Base Bracket -->
                    <rect x="${x0-18}" y="133" width="36" height="32" rx="3" fill="#182030" stroke="#334155" stroke-width="1.6" />
                    <!-- Red Digital Servo Body (Servo 2) -->
                    <rect x="${x0-14}" y="135" width="28" height="28" rx="2.5" fill="#dc2626" stroke="#991b1b" stroke-width="1.2" />
                    <rect x="${x0-14}" y="135" width="28" height="5.5" fill="#0f172a" /> <!-- Black cap -->
                    <rect x="${x0-14}" y="157.5" width="28" height="5.5" fill="#0f172a" /> <!-- Black cap -->
                    <rect x="${x0-10}" y="141" width="20" height="16" fill="#ef4444" />
                    <text x="${x0}" y="150" fill="#ffffff" font-size="4.2" font-family="'Inter', sans-serif" font-weight="900" text-anchor="middle">TIANKONGRC</text>
                    <!-- Black Servo Horn with 4 Radial Screws -->
                    <circle cx="${x0}" cy="${y0}" r="13" fill="#0f172a" stroke="#475569" stroke-width="1.6" />
                    <circle cx="${x0-7}" cy="${y0}" r="1.3" fill="#94a3b8" />
                    <circle cx="${x0+7}" cy="${y0}" r="1.3" fill="#94a3b8" />
                    <circle cx="${x0}" cy="${y0-7}" r="1.3" fill="#94a3b8" />
                    <circle cx="${x0}" cy="${y0+7}" r="1.3" fill="#94a3b8" />
                    <!-- Shoulder Main Pivot Bolt Center -->
                    <circle cx="${x0}" cy="${y0}" r="4.5" fill="#334155" stroke="#94a3b8" stroke-width="1.2" />
                    <circle cx="${x0}" cy="${y0}" r="1.8" fill="#e2e8f0" />
                </g>

                <!-- Articulated Robot Arm Links (4-Servo / 4-Point Kinematic Chain) -->
                <g id="robotArmSide">
                    <!-- PARALLEL STABILIZER CYLINDER ROD (Thick Polished Silver Aluminum Rod as in Image 2) -->
                    <!-- Round metal collar hubs with set screws on both ends -->
                    <circle cx="${rod1X}" cy="${rod1Y}" r="5.5" fill="#e2e8f0" stroke="#475569" stroke-width="1.4" />
                    <circle cx="${rod1X}" cy="${rod1Y}" r="2" fill="#0f172a" />
                    <circle cx="${rod2X}" cy="${rod2Y}" r="5.5" fill="#e2e8f0" stroke="#475569" stroke-width="1.4" />
                    <circle cx="${rod2X}" cy="${rod2Y}" r="2" fill="#0f172a" />
                    <!-- Polished Silver Rod with Specular Metallic Chrome Highlight -->
                    <line x1="${rod1X}" y1="${rod1Y}" x2="${rod2X}" y2="${rod2Y}" stroke="#64748b" stroke-width="7.5" stroke-linecap="round" />
                    <line x1="${rod1X}" y1="${rod1Y}" x2="${rod2X}" y2="${rod2Y}" stroke="#cbd5e1" stroke-width="5.5" stroke-linecap="round" />
                    <line x1="${rod1X}" y1="${rod1Y}" x2="${rod2X}" y2="${rod2Y}" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" />

                    <!-- MAIN UPPER ARM BEAM: Black Aluminum Dual U-Channel Bracket (Image 2) -->
                    <line x1="${x0}" y1="${y0}" x2="${elbowX}" y2="${elbowY}" stroke="#182030" stroke-width="19" stroke-linecap="round" />
                    <line x1="${x0}" y1="${y0}" x2="${elbowX}" y2="${elbowY}" stroke="#334155" stroke-width="13" stroke-linecap="round" />
                    <!-- Lightening Cutout Slots along beam -->
                    <line x1="${x0}" y1="${y0}" x2="${elbowX}" y2="${elbowY}" stroke="#0b1120" stroke-width="5" stroke-dasharray="10 8" stroke-linecap="round" />

                    <!-- TITIK 3 / SERVO 3: Elbow Bracket & Red Digital Servo (Image 2) -->
                    <!-- Elbow Outer Black Bracket -->
                    <rect x="${elbowX-16}" y="${elbowY-16}" width="32" height="32" rx="4" fill="#182030" stroke="#475569" stroke-width="1.6" />
                    <!-- Red Digital Servo Body (Servo 3) -->
                    <rect x="${elbowX-12}" y="${elbowY-12}" width="24" height="24" rx="2.5" fill="#dc2626" stroke="#991b1b" stroke-width="1.2" />
                    <rect x="${elbowX-12}" y="${elbowY-12}" width="24" height="4.5" fill="#0f172a" /> <!-- Black Cap -->
                    <rect x="${elbowX-12}" y="${elbowY+7.5}" width="24" height="4.5" fill="#0f172a" /> <!-- Black Cap -->
                    <rect x="${elbowX-8}" y="${elbowY-7}" width="16" height="14" fill="#ef4444" />
                    <text x="${elbowX}" y="${elbowY}" fill="#ffffff" font-size="3.8" font-family="'Inter', sans-serif" font-weight="900" text-anchor="middle">20KG</text>
                    <!-- Elbow Pivot Bearing & Bolt -->
                    <circle cx="${elbowX}" cy="${elbowY}" r="8.5" fill="#0f172a" stroke="#64748b" stroke-width="1.6" />
                    <circle cx="${elbowX}" cy="${elbowY}" r="3.2" fill="#cbd5e1" stroke="#334155" stroke-width="1" />

                    <!-- FOREARM & DUAL-SERVO WRIST ASSEMBLY (Rotates around Elbow Joint) -->
                    <g transform="rotate(${foreAngle * 180 / Math.PI}, ${elbowX}, ${elbowY})">
                        <!-- FOREARM LINK: Black Aluminum Channel from Elbow to Servo 4 -->
                        <line x1="${elbowX}" y1="${elbowY}" x2="${elbowX + L2 - 48}" y2="${elbowY}" stroke="#182030" stroke-width="15" stroke-linecap="round" />
                        <line x1="${elbowX}" y1="${elbowY}" x2="${elbowX + L2 - 48}" y2="${elbowY}" stroke="#334155" stroke-width="9" stroke-linecap="round" />
                        <line x1="${elbowX}" y1="${elbowY}" x2="${elbowX + L2 - 48}" y2="${elbowY}" stroke="#0b1120" stroke-width="3" stroke-dasharray="6 4" stroke-linecap="round" />

                        <!-- TITIK 4 / SERVO 4: Wrist Pitch Bracket & Red Servo -->
                        <rect x="${elbowX + L2 - 48}" y="${elbowY - 11}" width="16" height="22" rx="2.5" fill="#182030" stroke="#334155" stroke-width="1.3" />
                        <rect x="${elbowX + L2 - 46}" y="${elbowY - 9}" width="12" height="18" rx="2" fill="#dc2626" stroke="#991b1b" stroke-width="1" />
                        <rect x="${elbowX + L2 - 46}" y="${elbowY - 9}" width="12" height="3" fill="#0f172a" />
                        <rect x="${elbowX + L2 - 46}" y="${elbowY + 6}" width="12" height="3" fill="#0f172a" />
                        <rect x="${elbowX + L2 - 44}" y="${elbowY - 6}" width="8" height="12" fill="#ef4444" />
                        <text x="${elbowX + L2 - 40}" y="${elbowY + 3.5}" fill="#ffffff" font-size="5" font-family="'Inter', sans-serif" font-weight="900" text-anchor="middle">S4</text>

                        <!-- Circular Silver Aluminum Horn Disc (Driven by Servo 4 Pitch) -->
                        <circle cx="${elbowX + L2 - 31}" cy="${elbowY}" r="6.5" fill="#e2e8f0" stroke="#475569" stroke-width="1.3" />
                        <circle cx="${elbowX + L2 - 31}" cy="${elbowY}" r="2" fill="#0f172a" />
                        <circle cx="${elbowX + L2 - 31}" cy="${elbowY - 3.5}" r="0.8" fill="#334155" />
                        <circle cx="${elbowX + L2 - 31}" cy="${elbowY + 3.5}" r="0.8" fill="#334155" />

                        <!-- TITIK 5 / SERVO 5: Wrist Roll (Red Digital Servo) -->
                        <rect x="${elbowX + L2 - 30}" y="${elbowY - 8}" width="5" height="16" rx="1.2" fill="#182030" stroke="#334155" stroke-width="1" />
                        <rect x="${elbowX + L2 - 25}" y="${elbowY - 9}" width="16" height="18" rx="2" fill="#dc2626" stroke="#991b1b" stroke-width="1.1" />
                        <rect x="${elbowX + L2 - 25}" y="${elbowY - 9}" width="3.5" height="18" fill="#0f172a" />
                        <rect x="${elbowX + L2 - 12.5}" y="${elbowY - 9}" width="3.5" height="18" fill="#0f172a" />
                        <rect x="${elbowX + L2 - 21.5}" y="${elbowY - 6.5}" width="9" height="13" fill="#ef4444" />
                        <text x="${elbowX + L2 - 17}" y="${elbowY + 3.5}" fill="#ffffff" font-size="5" font-family="'Inter', sans-serif" font-weight="900" text-anchor="middle">S5</text>
                        <!-- Output Hub of Servo 5 -->
                        <circle cx="${elbowX + L2 - 9}" cy="${elbowY}" r="3" fill="#cbd5e1" stroke="#475569" stroke-width="0.9" />
                        <circle cx="${elbowX + L2 - 9}" cy="${elbowY}" r="1" fill="#0f172a" />

                        <!-- TITIK 6 / MECHANICAL GRIPPER 2-FINGER CLAWS -->
                        <!-- Upper Jaw Finger -->
                        <line x1="${elbowX + L2 - 9}" y1="${elbowY - 2.5}" x2="${elbowX + L2 - 1}" y2="${elbowY - 7.5}" stroke="#182030" stroke-width="3.5" stroke-linecap="round" />
                        <line x1="${elbowX + L2 - 1}" y1="${elbowY - 7.5}" x2="${elbowX + L2 + 7}" y2="${elbowY - 4}" stroke="#f59e0b" stroke-width="2.8" stroke-linecap="round" />
                        <!-- Lower Jaw Finger -->
                        <line x1="${elbowX + L2 - 9}" y1="${elbowY + 2.5}" x2="${elbowX + L2 - 1}" y2="${elbowY + 7.5}" stroke="#182030" stroke-width="3.5" stroke-linecap="round" />
                        <line x1="${elbowX + L2 - 1}" y1="${elbowY + 7.5}" x2="${elbowX + L2 + 7}" y2="${elbowY + 4}" stroke="#f59e0b" stroke-width="2.8" stroke-linecap="round" />
                    </g>
                </g>

                <!-- Interactive Target Handle (Orange Circle) at gripper tip -->
                <g id="sideTargetHandle" style="cursor: grab;">
                    <circle cx="${targetX}" cy="${targetY}" r="8" fill="#ff6b35" stroke="#ffffff" stroke-width="2.5" filter="drop-shadow(0 2px 5px rgba(255,107,53,0.55))" />
                    <text x="${targetX+13}" y="${targetY+4.5}" fill="#e7614e" font-weight="800" font-size="12" font-family="'Inter', sans-serif">R</text>
                </g>
            `;
        }

        // --- Render Top View (Theta angle) - 6-DOF Industrial Robot Arm ---
        function renderPolarTopView(theta) {
            const svg = document.getElementById('polarTopSvg');
            if (!svg) return;

            // Update live preview angle chips in modal
            const rVal = parseFloat(document.getElementById('polarInputR')?.value) || 24;
            const hVal = parseFloat(document.getElementById('polarInputH')?.value) || 0;
            const kin = calculatePolarKinematics(rVal, hVal, theta);
            const chip1 = document.getElementById('polarPreviewS1');
            const chip2 = document.getElementById('polarPreviewS2');
            const chip3 = document.getElementById('polarPreviewS3');
            const chip4 = document.getElementById('polarPreviewS4');
            const chip5 = document.getElementById('polarPreviewS5');
            if (chip1) chip1.innerText = `${kin.s1}°`;
            if (chip2) chip2.innerText = `${kin.s2}°`;
            if (chip3) chip3.innerText = `${kin.s3}°`;
            if (chip4) chip4.innerText = `${kin.s4}°`;
            if (chip5) chip5.innerText = `${kin.s5}°`;

            const cx = 180; // Turntable Center X
            const cy = 120; // Turntable Center Y
            const rFan = 115; // Sector radius

            // Fan sector path (semi-circle spanning rightward hemisphere -90° to +90°)
            const fanPath = `M ${cx},${cy - rFan} A ${rFan} ${rFan} 0 0,1 ${cx},${cy + rFan} Z`;

            // Calculate arm tip from theta (0° = straight right, +90° = up, -90° = down)
            const rad = (theta || 0) * Math.PI / 180;
            const armLen = 95;
            const tipX = cx + armLen * Math.cos(rad);
            const tipY = cy - armLen * Math.sin(rad);

            // Gripper prongs from top view
            const pRad = rad + Math.PI / 2;
            const clawSpread = 11;
            const c1X = tipX + clawSpread * Math.cos(pRad);
            const c1Y = tipY - clawSpread * Math.sin(pRad);
            const c2X = tipX - clawSpread * Math.cos(pRad);
            const c2Y = tipY + clawSpread * Math.sin(pRad);

            const tip1X = c1X + 18 * Math.cos(rad);
            const tip1Y = c1Y - 18 * Math.sin(rad);
            const tip2X = c2X + 18 * Math.cos(rad);
            const tip2Y = c2Y - 18 * Math.sin(rad);

            // Midpoint for elbow joint servo top cover
            const midX = cx + (tipX - cx) * 0.52;
            const midY = cy + (tipY - cy) * 0.52;

            svg.innerHTML = `
                <!-- Coordinate Axes -->
                <line x1="20" y1="${cy}" x2="380" y2="${cy}" stroke="#b8c2d8" stroke-dasharray="3 3" stroke-width="1.2" />
                <line x1="${cx}" y1="220" x2="${cx}" y2="25" stroke="#b8c2d8" stroke-dasharray="3 3" stroke-width="1.2" />
                <polygon points="${cx-4},26 ${cx},18 ${cx+4},26" fill="#64748b" />
                <text x="${cx+8}" y="20" fill="#64748b" font-weight="700" font-size="13" font-family="'Inter', sans-serif">θ</text>

                <!-- Blue Rotation Sector Fan -->
                <path d="${fanPath}" fill="rgba(79, 126, 247, 0.17)" stroke="rgba(79, 126, 247, 0.45)" stroke-dasharray="3 3" stroke-width="1.4" />

                <!-- 4-SERVO ROBOT ARM AS IN IMAGE #2 (Top View) -->
                <g id="robotBaseTop">
                    <!-- Oblong Black Aluminum Mounting Base Plate (Image 2) -->
                    <rect x="${cx-52}" y="${cy-42}" width="128" height="84" rx="10" fill="#182030" stroke="#334155" stroke-width="2" />
                    <!-- Left rounded edge mounting hole -->
                    <circle cx="${cx-42}" cy="${cy}" r="3" fill="#94a3b8" stroke="#475569" stroke-width="0.8" />
                    <!-- Right extension mounting holes and pass-through wire slots -->
                    <circle cx="${cx+64}" cy="${cy-26}" r="3" fill="#94a3b8" stroke="#475569" stroke-width="0.8" />
                    <circle cx="${cx+64}" cy="${cy+26}" r="3" fill="#94a3b8" stroke="#475569" stroke-width="0.8" />
                    <rect x="${cx+42}" y="${cy-14}" width="16" height="6" rx="2" fill="#0b1120" />
                    <rect x="${cx+42}" y="${cy+8}" width="16" height="6" rx="2" fill="#0b1120" />

                    <!-- 4 Golden Brass Standoff Pillar Tops (Image 2) -->
                    <circle cx="${cx-22}" cy="${cy-22}" r="4.5" fill="#eab308" stroke="#a16207" stroke-width="1" />
                    <circle cx="${cx-22}" cy="${cy-22}" r="1.5" fill="#78350f" />
                    <circle cx="${cx-22}" cy="${cy+22}" r="4.5" fill="#eab308" stroke="#a16207" stroke-width="1" />
                    <circle cx="${cx-22}" cy="${cy+22}" r="1.5" fill="#78350f" />
                    <circle cx="${cx+16}" cy="${cy-22}" r="4.5" fill="#eab308" stroke="#a16207" stroke-width="1" />
                    <circle cx="${cx+16}" cy="${cy-22}" r="1.5" fill="#78350f" />
                    <circle cx="${cx+16}" cy="${cy+22}" r="4.5" fill="#eab308" stroke="#a16207" stroke-width="1" />
                    <circle cx="${cx+16}" cy="${cy+22}" r="1.5" fill="#78350f" />

                    <!-- Turntable Bearing Disc & Hole Patterns (Titik 1: Base Yaw) -->
                    <circle cx="${cx}" cy="${cy}" r="34" fill="#1e293b" stroke="#475569" stroke-width="2" />
                    <circle cx="${cx}" cy="${cy}" r="26" fill="#2c3a54" stroke="#64748b" stroke-width="1" stroke-dasharray="3 3" />
                    <!-- Bearing perimeter mounting screw dots -->
                    <circle cx="${cx-20}" cy="${cy}" r="1.8" fill="#94a3b8" />
                    <circle cx="${cx+20}" cy="${cy}" r="1.8" fill="#94a3b8" />
                    <circle cx="${cx}" cy="${cy-20}" r="1.8" fill="#94a3b8" />
                    <circle cx="${cx}" cy="${cy+20}" r="1.8" fill="#94a3b8" />
                    <circle cx="${cx}" cy="${cy}" r="16" fill="#0f172a" stroke="#f59e0b" stroke-width="1.8" />
                </g>

                <!-- 4-SERVO Articulated Arm (Top View) pointing in direction θ -->
                <g id="robotArmTop">
                    <!-- Rotating Bracket & Shoulder Assembly -->
                    <g transform="rotate(${-theta}, ${cx}, ${cy})">
                        <!-- Shoulder Black U-Bracket -->
                        <rect x="${cx-16}" y="${cy-14}" width="32" height="28" rx="3" fill="#182030" stroke="#475569" stroke-width="1.4" />
                        <!-- Red Digital Shoulder Servo Body (Servo 2) -->
                        <rect x="${cx-12}" y="${cy-10}" width="24" height="20" rx="2" fill="#dc2626" stroke="#991b1b" stroke-width="1" />
                        <rect x="${cx-12}" y="${cy-10}" width="5" height="20" fill="#0f172a" />
                        <rect x="${cx+7}" y="${cy-10}" width="5" height="20" fill="#0f172a" />
                        <rect x="${cx-6}" y="${cy-7}" width="12" height="14" fill="#ef4444" />
                        <circle cx="${cx}" cy="${cy}" r="5" fill="#0f172a" stroke="#94a3b8" stroke-width="1" />

                        <!-- Parallel Polished Silver Stabilizer Cylinder Rod (Image 2) -->
                        <line x1="${cx+4}" y1="${cy-12}" x2="${cx+armLen*0.52+4}" y2="${cy-12}" stroke="#64748b" stroke-width="6" stroke-linecap="round" />
                        <line x1="${cx+4}" y1="${cy-12}" x2="${cx+armLen*0.52+4}" y2="${cy-12}" stroke="#cbd5e1" stroke-width="4.5" stroke-linecap="round" />
                        <line x1="${cx+4}" y1="${cy-12}" x2="${cx+armLen*0.52+4}" y2="${cy-12}" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" />
                        <circle cx="${cx+4}" cy="${cy-12}" r="3.5" fill="#e2e8f0" stroke="#475569" stroke-width="0.8" />
                        <circle cx="${cx+armLen*0.52+4}" cy="${cy-12}" r="3.5" fill="#e2e8f0" stroke="#475569" stroke-width="0.8" />

                        <!-- Main Upper Arm Beam (Black Aluminum Channel with Cutouts) -->
                        <line x1="${cx}" y1="${cy}" x2="${cx+armLen*0.52}" y2="${cy}" stroke="#182030" stroke-width="16" stroke-linecap="round" />
                        <line x1="${cx}" y1="${cy}" x2="${cx+armLen*0.52}" y2="${cy}" stroke="#334155" stroke-width="10" stroke-linecap="round" />
                        <line x1="${cx}" y1="${cy}" x2="${cx+armLen*0.52}" y2="${cy}" stroke="#0b1120" stroke-width="3" stroke-dasharray="6 4" stroke-linecap="round" />

                        <!-- Elbow Joint & Red Servo 3 (Titik 3) -->
                        <rect x="${cx+armLen*0.52-12}" y="${cy-13}" width="24" height="26" rx="3" fill="#182030" stroke="#475569" stroke-width="1.2" />
                        <rect x="${cx+armLen*0.52-9}" y="${cy-10}" width="18" height="20" rx="2" fill="#dc2626" stroke="#991b1b" stroke-width="1" />
                        <rect x="${cx+armLen*0.52-9}" y="${cy-10}" width="4" height="20" fill="#0f172a" />
                        <rect x="${cx+armLen*0.52+5}" y="${cy-10}" width="4" height="20" fill="#0f172a" />
                        <circle cx="${cx+armLen*0.52}" cy="${cy}" r="4" fill="#0f172a" stroke="#cbd5e1" stroke-width="0.8" />

                        <!-- Forearm Link Beam (Elbow to Wrist) -->
                        <line x1="${cx+armLen*0.52}" y1="${cy}" x2="${cx+armLen-26}" y2="${cy}" stroke="#182030" stroke-width="14" stroke-linecap="round" />
                        <line x1="${cx+armLen*0.52}" y1="${cy}" x2="${cx+armLen-26}" y2="${cy}" stroke="#334155" stroke-width="8" stroke-linecap="round" />
                        <line x1="${cx+armLen*0.52}" y1="${cy}" x2="${cx+armLen-26}" y2="${cy}" stroke="#0b1120" stroke-width="2.5" stroke-dasharray="5 4" stroke-linecap="round" />

                        <!-- Dual-Servo Wrist Assembly (S4 Pitch + S5 Roll) -->
                        <!-- SERVO 4 (Wrist Pitch) -->
                        <rect x="${cx+armLen-26}" y="${cy-10}" width="16" height="20" rx="2" fill="#182030" stroke="#334155" stroke-width="1.2" />
                        <rect x="${cx+armLen-24}" y="${cy-8}" width="12" height="16" rx="1.5" fill="#dc2626" stroke="#991b1b" stroke-width="1" />
                        <text x="${cx+armLen-18}" y="${cy+3}" fill="#ffffff" font-size="4" font-family="'Inter', sans-serif" font-weight="900" text-anchor="middle">S4</text>

                        <!-- Circular Silver Disc Horn -->
                        <circle cx="${cx+armLen-9}" cy="${cy}" r="6" fill="#e2e8f0" stroke="#475569" stroke-width="1.2" />
                        <circle cx="${cx+armLen-9}" cy="${cy}" r="1.8" fill="#0f172a" />

                        <!-- SERVO 5 (Wrist Roll - S5) -->
                        <rect x="${cx+armLen-8}" y="${cy-8.5}" width="16" height="17" rx="2" fill="#dc2626" stroke="#991b1b" stroke-width="1" />
                        <rect x="${cx+armLen-8}" y="${cy-8.5}" width="3" height="17" fill="#0f172a" />
                        <rect x="${cx+armLen+5}" y="${cy-8.5}" width="3" height="17" fill="#0f172a" />
                        <rect x="${cx+armLen-5}" y="${cy-6}" width="10" height="12" fill="#ef4444" />
                        <text x="${cx+armLen}" y="${cy+3}" fill="#ffffff" font-size="4" font-family="'Inter', sans-serif" font-weight="900" text-anchor="middle">S5</text>
                        <!-- Output hub -->
                        <circle cx="${cx+armLen+9}" cy="${cy}" r="3" fill="#cbd5e1" stroke="#475569" stroke-width="1" />

                        <!-- Mechanical Gripper 2-Finger Claw from Top -->
                        <!-- Upper Jaw -->
                        <line x1="${cx+armLen+9}" y1="${cy-3}" x2="${cx+armLen+17}" y2="${cy-8}" stroke="#182030" stroke-width="3.2" stroke-linecap="round" />
                        <line x1="${cx+armLen+17}" y1="${cy-8}" x2="${cx+armLen+25}" y2="${cy-4}" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round" />
                        <!-- Lower Jaw -->
                        <line x1="${cx+armLen+9}" y1="${cy+3}" x2="${cx+armLen+17}" y2="${cy+8}" stroke="#182030" stroke-width="3.2" stroke-linecap="round" />
                        <line x1="${cx+armLen+17}" y1="${cy+8}" x2="${cx+armLen+25}" y2="${cy+4}" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round" />
                    </g>

                    <!-- Interactive Tip Handle Indicator (Blue Handle) at gripper tip -->
                    <circle cx="${tipX}" cy="${tipY}" r="8.5" fill="#3b82f6" stroke="#ffffff" stroke-width="2.5" filter="drop-shadow(0 2px 5px rgba(59,130,246,0.55))" style="cursor: grab;" />
                    <text x="${tipX + 13 * Math.cos(rad)}" y="${tipY - 13 * Math.sin(rad) + 4.5}" fill="#3b82f6" font-weight="800" font-size="12" font-family="'Inter', sans-serif">θ</text>
                </g>
            `;
        }

        // --- Interaction Handlers for Visualizers & Inputs ---
        function initPolarModalInteractions() {
            const inputR = document.getElementById('polarInputR');
            const inputH = document.getElementById('polarInputH');
            const inputTh = document.getElementById('polarInputTheta');
            const sideSvg = document.getElementById('polarSideSvg');
            const topSvg = document.getElementById('polarTopSvg');

            // Two-way sync: input changes update SVGs
            const updateFromInputs = () => {
                const r = parseFloat(inputR.value) || 0;
                const h = parseFloat(inputH.value) || 0;
                const th = parseFloat(inputTh.value) || 0;
                renderPolarSideView(r, h);
                renderPolarTopView(th);
            };

            if (inputR) inputR.addEventListener('input', updateFromInputs);
            if (inputH) inputH.addEventListener('input', updateFromInputs);
            if (inputTh) inputTh.addEventListener('input', updateFromInputs);

            // Left SVG Dragging (R vs H)
            const handleSideMove = (e) => {
                if (!isDraggingSide || !sideSvg) return;
                const rect = sideSvg.getBoundingClientRect();
                const clientX = e.touches ? e.touches[0].clientX : e.clientX;
                const clientY = e.touches ? e.touches[0].clientY : e.clientY;

                // Map client to SVG coordinates
                const svgX = ((clientX - rect.left) / rect.width) * 420;
                const svgY = ((clientY - rect.top) / rect.height) * 240;

                const x0 = 110;
                const y0 = 150;
                const scale = 5.2;

                let r = Math.round((svgX - x0) / scale);
                let h = Math.round((y0 - svgY) / scale);

                r = Math.max(0, Math.min(24, r));
                h = Math.max(-10, Math.min(20, h));

                inputR.value = r;
                inputH.value = h;
                renderPolarSideView(r, h);
            };

            if (sideSvg) {
                sideSvg.addEventListener('mousedown', (e) => {
                    isDraggingSide = true;
                    handleSideMove(e);
                });
                sideSvg.addEventListener('touchstart', (e) => {
                    isDraggingSide = true;
                    handleSideMove(e);
                }, { passive: true });
            }

            // Right SVG Dragging (θ angle)
            const handleTopMove = (e) => {
                if (!isDraggingTop || !topSvg) return;
                const rect = topSvg.getBoundingClientRect();
                const clientX = e.touches ? e.touches[0].clientX : e.clientX;
                const clientY = e.touches ? e.touches[0].clientY : e.clientY;

                const svgX = ((clientX - rect.left) / rect.width) * 420;
                const svgY = ((clientY - rect.top) / rect.height) * 240;

                const cx = 180;
                const cy = 120;

                const angleRad = Math.atan2(cy - svgY, svgX - cx);
                let th = Math.round(angleRad * 180 / Math.PI);
                th = Math.max(-90, Math.min(90, th));

                inputTh.value = th;
                renderPolarTopView(th);
            };

            if (topSvg) {
                topSvg.addEventListener('mousedown', (e) => {
                    isDraggingTop = true;
                    handleTopMove(e);
                });
                topSvg.addEventListener('touchstart', (e) => {
                    isDraggingTop = true;
                    handleTopMove(e);
                }, { passive: true });
            }

            // Global mouseup / touchend to release drag
            window.addEventListener('mousemove', (e) => {
                if (isDraggingSide) handleSideMove(e);
                if (isDraggingTop) handleTopMove(e);
            });
            window.addEventListener('touchmove', (e) => {
                if (isDraggingSide) handleSideMove(e);
                if (isDraggingTop) handleTopMove(e);
            }, { passive: true });

            window.addEventListener('mouseup', () => {
                isDraggingSide = false;
                isDraggingTop = false;
            });
            window.addEventListener('touchend', () => {
                isDraggingSide = false;
                isDraggingTop = false;
            });

            // Close on overlay backdrop click
            const polarModal = document.getElementById('polarModal');
            if (polarModal) {
                polarModal.addEventListener('click', (e) => {
                    if (e.target === polarModal) closePolarModal();
                });
            }

            // Close on Escape key
            window.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && polarModal && polarModal.classList.contains('show')) {
                    closePolarModal();
                }
            });
        }

        // Attach global functions to window
        window.openPolarModal = openPolarModal;
        window.closePolarModal = closePolarModal;
        window.confirmPolarModal = confirmPolarModal;
        window.attachPolarBlockListeners = attachPolarBlockListeners;
        window.initPolarModalInteractions = initPolarModalInteractions;

        // Tab switching (Hardware / Serial / Log)
        document.addEventListener('click', (e) => {
            if (e.target.classList.contains('tab-btn')) {
                const tab = e.target.dataset.tab;
                document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                e.target.classList.add('active');

                const paneMap = { hardware: 'paneHardware', serial: 'paneSerial', log: 'paneLog' };
                document.querySelectorAll('.panel-pane').forEach(p => p.classList.remove('active'));
                const targetPane = document.getElementById(paneMap[tab] || 'paneHardware');
                if (targetPane) targetPane.classList.add('active');
            }
        });

        // ======================================================================
        // 7. CREATE FUNCTION MODAL (uCode/Scratch style)
        // ======================================================================
        let customFunctions = [];
        let currentFuncInputs = []; // {type: 'number'|'boolean'|'label', name: string}
        let pendingInputType = null;

        function openFuncModal() {
            const modal = document.getElementById('funcModal');
            document.getElementById('funcNameInput').value = 'Function name1';
            currentFuncInputs = [];
            updateFuncPreview();
            modal.classList.add('show');
            setTimeout(() => {
                const input = document.getElementById('funcNameInput');
                input.focus();
                input.select();
            }, 300);
        }

        function closeFuncModal() {
            document.getElementById('funcModal').classList.remove('show');
        }

        // Add input via option cards
        function addFuncInput(type) {
            pendingInputType = type;
            const popup = document.getElementById('paramNamePopup');
            const input = document.getElementById('paramPopupInput');
            const label = document.getElementById('paramPopupLabel');

            if (type === 'number') {
                label.textContent = 'Enter input name (number or text):';
                input.placeholder = 'e.g. angle';
            } else if (type === 'boolean') {
                label.textContent = 'Enter boolean input name:';
                input.placeholder = 'e.g. isOpen';
            } else {
                label.textContent = 'Enter label text:';
                input.placeholder = 'e.g. with speed';
            }

            input.value = '';
            popup.classList.add('show');
            setTimeout(() => input.focus(), 200);
        }

        function closeParamPopup() {
            document.getElementById('paramNamePopup').classList.remove('show');
            pendingInputType = null;
        }

        function confirmParamPopup() {
            const name = document.getElementById('paramPopupInput').value.trim();
            if (!name) return;

            currentFuncInputs.push({ type: pendingInputType, name: name });
            closeParamPopup();
            updateFuncPreview();
        }

        // Handle Enter key in popup
        document.addEventListener('DOMContentLoaded', () => {
            const popupInput = document.getElementById('paramPopupInput');
            if (popupInput) {
                popupInput.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') confirmParamPopup();
                    if (e.key === 'Escape') closeParamPopup();
                });
            }
        });

        function removeInput(index) {
            currentFuncInputs.splice(index, 1);
            updateFuncPreview();
        }

        function updateFuncPreview() {
            const hatBody = document.getElementById('funcHatBody');
            const nameInput = document.getElementById('funcNameInput');

            // Rebuild the hat block contents
            // Keep the name input, then add chips for each param/label
            let html = `<input type="text" class="func-name-input" id="funcNameInput"
                value="${nameInput ? nameInput.value : 'Function name1'}" placeholder="Function name"
                oninput="updateFuncPreview()" autocomplete="off">`;

            currentFuncInputs.forEach((item, idx) => {
                if (item.type === 'number') {
                    html += `<span class="func-param-chip" title="Click to remove" onclick="removeInput(${idx})">${item.name}</span>`;
                } else if (item.type === 'boolean') {
                    html += `<span class="func-param-chip is-boolean" title="Click to remove" onclick="removeInput(${idx})">${item.name}</span>`;
                } else {
                    html += `<span class="func-label-chip" title="Click to remove" onclick="removeInput(${idx})">${item.name}</span>`;
                }
            });

            hatBody.innerHTML = html;
        }

        function createCustomFunction() {
            const nameInput = document.getElementById('funcNameInput');
            const name = nameInput ? nameInput.value.trim() : '';
            if (!name) {
                showToast('⚠️ Please enter a function name');
                return;
            }

            // Sanitize name for valid block type ID
            const safeId = 'custom_func_' + name.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();

            // Check for duplicate
            if (customFunctions.find(f => f.id === safeId)) {
                showToast('⚠️ Function "' + name + '" already exists');
                return;
            }

            const inputs = [...currentFuncInputs];
            const params = inputs.filter(i => i.type !== 'label');

            // Store function definition
            const funcDef = { id: safeId, name: name, inputs: inputs, params: params };
            customFunctions.push(funcDef);

            // Create define block (hat block)
            const defineType = safeId + '_define';
            Blockly.Blocks[defineType] = {
                init: function() {
                    let dummyInput = this.appendDummyInput().appendField('define ' + name);
                    inputs.forEach(item => {
                        if (item.type === 'label') {
                            dummyInput.appendField('  ' + item.name);
                        }
                    });
                    params.forEach(p => {
                        const checkType = p.type === 'boolean' ? 'Boolean' : null;
                        this.appendValueInput('PARAM_' + p.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_'))
                            .setCheck(checkType)
                            .appendField(p.name + ':');
                    });
                    if (params.length > 0) {
                        this.setInputsInline(true);
                    }
                    this.appendStatementInput('STACK');
                    this.setColour('#FF6680');
                    this.setTooltip('Define function: ' + name);
                    this.setDeletable(true);
                }
            };
            Blockly.JavaScript.forBlock[defineType] = function(block) {
                const argNames = params.map(p => p.name.replace(/[^a-zA-Z0-9_]/g, '_'));
                const body = Blockly.JavaScript.statementToCode(block, 'STACK');
                return `async function ${name.replace(/[^a-zA-Z0-9_]/g, '_')}(${argNames.join(', ')}) {\n${body}}\n`;
            };

            // Create call block
            const callType = safeId + '_call';
            Blockly.Blocks[callType] = {
                init: function() {
                    let dummyInput = this.appendDummyInput().appendField(name);
                    inputs.forEach(item => {
                        if (item.type === 'label') {
                            dummyInput.appendField('  ' + item.name);
                        }
                    });
                    params.forEach(p => {
                        const checkType = p.type === 'boolean' ? 'Boolean' : null;
                        this.appendValueInput('ARG_' + p.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_'))
                            .setCheck(checkType)
                            .appendField(p.name + ':');
                    });
                    this.setInputsInline(true);
                    this.setPreviousStatement(true, null);
                    this.setNextStatement(true, null);
                    this.setColour('#FF6680');
                    this.setTooltip('Call function: ' + name);
                }
            };
            Blockly.JavaScript.forBlock[callType] = function(block) {
                const args = params.map(p => {
                    const argKey = 'ARG_' + p.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
                    return Blockly.JavaScript.valueToCode(block, argKey, Blockly.JavaScript.ORDER_ATOMIC) || (p.type === 'boolean' ? 'false' : '0');
                });
                return `await ${name.replace(/[^a-zA-Z0-9_]/g, '_')}(${args.join(', ')});\n`;
            };

            // Update the toolbox to include the new function blocks
            updateToolboxWithFunctions();

            closeFuncModal();
            showToast('🧩 Function "' + name + '" created!');

            // Switch to My Functions category
            setTimeout(() => {
                const mfCatItem = document.querySelector('[data-category-name="My Functions"]');
                if (mfCatItem) mfCatItem.click();
            }, 100);
        }

        function updateToolboxWithFunctions() {
            const toolboxXml = document.getElementById('toolbox');

            // Remove old custom-functions category if exists
            const existingCustomCat = toolboxXml.querySelector('category[name="My Functions"]');
            if (existingCustomCat) existingCustomCat.remove();

            if (customFunctions.length === 0) return;

            // Create a new category for custom functions
            const customCat = document.createElementNS('http://www.w3.org/1999/xhtml', 'category');
            customCat.setAttribute('name', 'My Functions');
            customCat.setAttribute('colour', '#FF6680');

            customFunctions.forEach(f => {
                const defineBlock = document.createElement('block');
                defineBlock.setAttribute('type', f.id + '_define');
                customCat.appendChild(defineBlock);

                const callBlock = document.createElement('block');
                callBlock.setAttribute('type', f.id + '_call');
                customCat.appendChild(callBlock);
            });

            // Insert after the Functions category
            const funcCat = toolboxXml.querySelector('category[name="Functions"]');
            if (funcCat && funcCat.nextSibling) {
                toolboxXml.insertBefore(customCat, funcCat.nextSibling);
            } else {
                toolboxXml.appendChild(customCat);
            }

            // Refresh Blockly toolbox
            workspace.updateToolbox(toolboxXml);

            // Also update sidebar to include "My Functions" if not present
            if (!document.querySelector('[data-category-name="My Functions"]')) {
                const funcItem = document.querySelector('[data-category-name="Functions"]');
                if (funcItem) {
                    const newItem = document.createElement('div');
                    newItem.className = 'cat-item';
                    newItem.dataset.categoryName = 'My Functions';
                    newItem.innerHTML = `
                        <div class="cat-icon" style="background:#FF6680">📦</div>
                        <div class="cat-label">My Funcs</div>
                    `;
                    newItem.addEventListener('click', () => selectCategory('My Functions', newItem));
                    funcItem.insertAdjacentElement('afterend', newItem);
                }
            }
        }

        // Override the selectCategory to also handle opening the modal
        const _originalSelectCategory = selectCategory;
        selectCategory = function(name, element) {
            _originalSelectCategory(name, element);
        };

        // Inject "Create a new function" button into the Blockly flyout
        function injectCreateFunctionButton() {
            const btn = document.createElement('button');
            btn.id = 'createFuncBtn';
            btn.innerHTML = '＋ Create a new function';
            btn.style.cssText = `
                position: absolute;
                top: 8px;
                left: calc(var(--sidebar-width) + 12px);
                z-index: 25;
                background: white;
                border: 2px solid #ffccd5;
                border-radius: 24px;
                padding: 8px 20px;
                font-size: 13px;
                font-weight: 600;
                color: #FF6680;
                cursor: pointer;
                font-family: 'Inter', sans-serif;
                box-shadow: 0 2px 10px rgba(255, 102, 128, 0.15);
                transition: all 0.25s ease;
                display: none;
            `;
            btn.addEventListener('mouseenter', () => {
                btn.style.background = 'linear-gradient(135deg, #FF6680, #FF4D6A)';
                btn.style.color = 'white';
                btn.style.borderColor = '#FF6680';
                btn.style.boxShadow = '0 4px 16px rgba(255, 102, 128, 0.35)';
                btn.style.transform = 'translateY(-1px)';
            });
            btn.addEventListener('mouseleave', () => {
                btn.style.background = 'white';
                btn.style.color = '#FF6680';
                btn.style.borderColor = '#ffccd5';
                btn.style.boxShadow = '0 2px 10px rgba(255, 102, 128, 0.15)';
                btn.style.transform = 'translateY(0)';
            });
            btn.addEventListener('click', openFuncModal);
            document.querySelector('.app-body').appendChild(btn);

            // Show/hide based on active category
            const observer = new MutationObserver(() => {
                const activeCat = document.querySelector('.cat-item.active');
                if (activeCat && (activeCat.dataset.categoryName === 'Functions' || activeCat.dataset.categoryName === 'My Functions')) {
                    btn.style.display = 'block';
                } else {
                    btn.style.display = 'none';
                }
            });

            const sidebar = document.getElementById('categorySidebar');
            observer.observe(sidebar, { subtree: true, attributes: true, attributeFilter: ['class'] });

            sidebar.addEventListener('click', () => {
                setTimeout(() => {
                    const activeCat = document.querySelector('.cat-item.active');
                    if (activeCat && (activeCat.dataset.categoryName === 'Functions' || activeCat.dataset.categoryName === 'My Functions')) {
                        btn.style.display = 'block';
                    } else {
                        btn.style.display = 'none';
                    }
                }, 50);
            });
        }

        // Close modal on overlay click
        document.getElementById('funcModal').addEventListener('click', (e) => {
            if (e.target === e.currentTarget) closeFuncModal();
        });

        // Close modal on Escape key
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                const popup = document.getElementById('paramNamePopup');
                if (popup.classList.contains('show')) {
                    closeParamPopup();
                } else {
                    closeFuncModal();
                }
            }
        });

        // Custom Functions button disabled (sidebar contains Events, Control, Motion only)

        // ======================================================================
        // 8. HARDWARE CONNECTION MANAGEMENT
        // ======================================================================
        let connectionState = 'disconnected'; // disconnected, connecting, connected
        let connectedMethod = null;
        let connectedInfo = {};
        let selectedWifiNetwork = null;

        function openConnModal() {
            document.getElementById('connModal').classList.add('show');
        }

        function closeConnModal() {
            document.getElementById('connModal').classList.remove('show');
        }

        function selectConnMethod(method) {
            closeConnModal();
            if (method === 'wifi') {
                openSubDialog('wifiDialog');
                simulateWifiScan();
            } else if (method === 'hotspot') {
                openSubDialog('hotspotDialog');
            } else if (method === 'ip') {
                openSubDialog('ipDialog');
            } else if (method === 'serial') {
                connectViaSerial();
            }
        }

        function openSubDialog(id) {
            document.getElementById(id).classList.add('show');
        }

        function closeSubDialog(id) {
            document.getElementById(id).classList.remove('show');
        }

        // Wi-Fi scanning — show realistic local active networks
        function simulateWifiScan() {
            const scanning = document.getElementById('wifiScanning');
            const listContainer = document.getElementById('wifiListContainer');
            const list = document.getElementById('wifiNetworkList');
            const passField = document.getElementById('wifiPassField');
            const connBtn = document.getElementById('wifiConnBtn');
            const rescanBtn = document.getElementById('wifiRescanBtn');

            scanning.style.display = 'flex';
            listContainer.style.display = 'none';
            passField.style.display = 'none';
            connBtn.disabled = true;
            selectedWifiNetwork = null;
            if (rescanBtn) rescanBtn.classList.add('scanning');

            // Generate realistic local Wi-Fi networks
            const baseNetworks = [
                { name: 'POLMIND-ARM-001', signal: 4, security: 'WPA2', mac: 'A4:CF:12:8B:3E:01', freq: '2.4 GHz', locked: true },
                { name: 'POLMIND-LAB',     signal: 3, security: 'WPA2', mac: '00:1A:2B:3C:4D:5E', freq: '5 GHz',   locked: true },
                { name: 'Indihome_F1A2',   signal: 3, security: 'WPA2', mac: 'E8:48:B8:C0:F1:A2', freq: '2.4 GHz', locked: true },
                { name: 'Workshop-5G',     signal: 2, security: 'WPA3', mac: '3C:71:BF:AA:11:04', freq: '5 GHz',   locked: true },
                { name: 'ESP32-RobotARM',  signal: 4, security: 'Open', mac: '24:0A:C4:9E:22:F8', freq: '2.4 GHz', locked: false },
                { name: 'Telkomsel_AP',    signal: 2, security: 'WPA2', mac: '00:25:9C:1D:88:3F', freq: '2.4 GHz', locked: true },
                { name: 'IoT-Sensor-Net',  signal: 1, security: 'WPA2', mac: 'DC:4F:22:6A:BD:10', freq: '2.4 GHz', locked: true },
                { name: 'KAMPUS-POLMIND',  signal: 2, security: 'WPA2-Enterprise', mac: '00:0C:E6:39:AA:77', freq: '5 GHz', locked: true },
                { name: 'AndroidAP_Rojak', signal: 3, security: 'WPA2', mac: 'F0:D7:AA:12:34:56', freq: '2.4 GHz', locked: true },
            ];

            // Randomize signal slightly each scan to feel realistic
            const networks = baseNetworks.map(n => ({
                ...n,
                signal: Math.max(1, Math.min(4, n.signal + (Math.random() > 0.7 ? (Math.random() > 0.5 ? 1 : -1) : 0)))
            })).sort((a, b) => b.signal - a.signal); // Sort by signal strength

            // Simulate scan delay (1.5 - 2.5s)
            const scanTime = 1500 + Math.random() * 1000;
            setTimeout(() => {
                scanning.style.display = 'none';
                listContainer.style.display = 'block';
                if (rescanBtn) rescanBtn.classList.remove('scanning');

                // Update count label
                document.getElementById('wifiCountLabel').textContent = networks.length + ' jaringan ditemukan';

                list.innerHTML = '';
                networks.forEach(net => {
                    const item = document.createElement('div');
                    item.className = 'wifi-network-item';

                    // Build signal bars
                    let barsHtml = '<div class="wifi-signal-bars">';
                    for (let i = 1; i <= 4; i++) {
                        barsHtml += `<div class="bar ${i <= net.signal ? 'active' : ''}"></div>`;
                    }
                    barsHtml += '</div>';

                    // Security badge
                    const secBadge = net.security === 'Open'
                        ? '<span class="wifi-security-badge open">OPEN</span>'
                        : `<span class="wifi-security-badge">${net.security}</span>`;

                    item.innerHTML = `
                        ${barsHtml}
                        <div class="wifi-info">
                            <div class="wifi-name">${net.name}</div>
                            <div class="wifi-meta">
                                <span>${net.freq}</span>
                                <span>${net.mac}</span>
                            </div>
                        </div>
                        <div class="wifi-security">
                            ${secBadge}
                            <span>${net.locked ? '🔒' : '🔓'}</span>
                        </div>
                    `;
                    item.addEventListener('click', () => {
                        list.querySelectorAll('.wifi-network-item').forEach(i => i.classList.remove('selected'));
                        item.classList.add('selected');
                        selectedWifiNetwork = net;
                        connBtn.disabled = false;
                        if (net.locked) {
                            passField.style.display = 'flex';
                            setTimeout(() => document.getElementById('wifiPassInput').focus(), 100);
                        } else {
                            passField.style.display = 'none';
                        }
                    });
                    list.appendChild(item);
                });
            }, scanTime);
        }

        function connectViaWifi() {
            if (!selectedWifiNetwork) return;
            closeSubDialog('wifiDialog');
            simulateConnection('Wi-Fi', selectedWifiNetwork.name);
        }

        function connectViaHotspot() {
            const ssid = document.getElementById('hotspotSSID').value.trim();
            if (!ssid) { showToast('⚠️ Please enter hotspot name'); return; }
            closeSubDialog('hotspotDialog');
            simulateConnection('Hotspot', ssid);
        }

        function connectViaIP() {
            const ip = document.getElementById('ipAddress').value.trim();
            const port = document.getElementById('ipPort').value.trim();
            if (!ip) { showToast('⚠️ Please enter IP address'); return; }
            closeSubDialog('ipDialog');
            simulateConnection('IP', ip + ':' + (port || '8080'));
        }

        let serialPort = null;
        let serialReader = null;
        let serialWriter = null;
        let serialDoneResolver = null;
        let serialReadableClosed = null;
        let awaitingMovingAck = false;
        let firmwareEmitsMoving = false;
        let keepAliveInterval = null;

        let lastSerialRxTime = 0;
        let noResponseWarned = false;

        function appendLogEntry(containerId, tag, text, color) {
            const el = document.getElementById(containerId);
            if (!el) return;
            const line = document.createElement('div');
            const t = new Date().toLocaleTimeString();
            const safe = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            line.innerHTML = `<span style="color:#64748b">${t}</span> <span style="color:${color};font-weight:700">${tag}</span> ${safe}`;
            el.appendChild(line);
            while (el.childNodes.length > 250) el.removeChild(el.firstChild);
            el.scrollTop = el.scrollHeight;
        }

        function serialLog(dir, text) {
            const color = dir === 'TX' ? '#60a5fa' : dir === 'RX' ? '#4ade80' : '#fbbf24';
            appendLogEntry('serialLog', dir, text, color);
        }

        function appLog(level, text) {
            const color = level === 'ERR' ? '#f87171'
                : level === 'WARN' ? '#fbbf24'
                : level === 'OK' ? '#4ade80' : '#93c5fd';
            appendLogEntry('appLog', level, text, color);
        }

        function clearSerialLog() {
            const el = document.getElementById('serialLog');
            if (el) el.innerHTML = '';
        }

        function clearAppLog() {
            const el = document.getElementById('appLog');
            if (el) el.innerHTML = '';
        }

        async function sendQuickSerial(cmd) {
            if (!serialPort || connectionState !== 'connected') {
                showToast('⚠️ Hubungkan ke USB Serial terlebih dahulu.');
                return;
            }
            await sendRawSerialLine(cmd, 'TX');
        }

        window.clearSerialLog = clearSerialLog;
        window.clearAppLog = clearAppLog;
        window.sendQuickSerial = sendQuickSerial;

        function updateProtocolBadge() {
            const badge = document.getElementById('protocolBadge');
            if (!badge) return;
            if (robotProtocol === 'ik') {
                badge.textContent = 'IK';
                badge.style.background = '#dbeafe';
                badge.style.color = '#1d4ed8';
            } else {
                badge.textContent = 'CSV';
                badge.style.background = '#fef3c7';
                badge.style.color = '#b45309';
            }
        }

        function startKeepAlive() {
            stopKeepAlive();
            if (robotProtocol !== 'legacy') return;
            keepAliveInterval = setInterval(() => {
                if (serialPort && connectionState === 'connected' && !isRunning && robotProtocol === 'legacy') {
                    sendSerialCommand(true);
                }
            }, 500);
        }

        function stopKeepAlive() {
            if (keepAliveInterval) {
                clearInterval(keepAliveInterval);
                keepAliveInterval = null;
            }
        }
        
        // Robot State (Base, Shoulder, Elbow, WristPitch, WristRoll, Gripper, Speed, HoldTime)
        // Titik 0 Kalibrasi: Base=70, Shoulder=10, Elbow=170, WristP=45, WristR=17, Gripper=0
        let robotState = { b: 70, s: 10, e: 170, wp: 45, wr: 17, g: 0, sp: 5, hold: 0 };

        async function connectViaSerial() {
            if (!("serial" in navigator)) {
                showToast("❌ Browser ini tidak mendukung Web Serial API. Gunakan Chrome/Edge di PC.");
                return;
            }

            try {
                // Tutup koneksi lama dulu kalau masih ada (hindari error "port already open")
                if (serialPort) {
                    await disconnectDevice();
                }

                // Request port from user
                serialPort = await navigator.serial.requestPort();
                
                // Open the port at 115200 baud (sama dengan Serial.begin(115200))
                await serialPort.open({ baudRate: 115200 });
                serialLog('INFO', 'Port dibuka @115200');
                
                // Reset ESP32 ke mode RUN (bukan mode download):
                // IO0 dilepas (DTR=false), EN ditarik sebentar (RTS=true) lalu dilepas
                robotProtocol = 'ik';
                updateProtocolBadge();
                try {
                    await serialPort.setSignals({ dataTerminalReady: false, requestToSend: true });
                    await new Promise(r => setTimeout(r, 120));
                    await serialPort.setSignals({ dataTerminalReady: false, requestToSend: false });
                    serialLog('INFO', 'ESP32 di-reset, menunggu respon firmware...');
                } catch(e) {
                    console.warn("SetSignals not supported on this device, ignoring.");
                }
                lastSerialRxTime = 0;
                noResponseWarned = false;
                
                connectionState = 'connected';
                connectedMethod = 'Serial (USB)';
                connectedInfo = { method: 'Serial (USB)', target: 'ESP32 COM Port' };
                updateConnectionUI();
                showToast('✅ Terhubung ke Robot via USB Serial!');

                // Start listening to the port first
                readSerialData();

                // Beri waktu ESP32 booting (~1.5 detik) sebelum siap mengirim perintah
                await new Promise(r => setTimeout(r, 1500));

                // Keep-alive CSV hanya untuk firmware lama (tidak dikirim ke firmware IK)
                if (robotProtocol === 'legacy') {
                    startKeepAlive();
                } else {
                    serialLog('INFO', 'Mode IK siap (contoh: X0 Y200 Z150, HOME, G0, G1)');
                }

                // Cek apakah robot membalas
                setTimeout(() => {
                    if (connectionState === 'connected' && serialPort && lastSerialRxTime === 0) {
                        serialLog('INFO', 'Belum ada balasan dari ESP32!');
                        showToast('⚠️ ESP32 belum membalas. Cek port COM yang dipilih / tutup Serial Monitor Arduino IDE.');
                    }
                }, 2500);

            } catch (error) {
                console.error("Serial connection error:", error);
                const msg = error && error.message ? error.message : String(error);
                serialLog('INFO', 'Gagal connect: ' + msg);
                if (msg.toLowerCase().includes('failed to open serial port') || msg.toLowerCase().includes('access denied')) {
                    serialLog('INFO', 'COM3 sedang dipakai aplikasi lain. Tutup Serial Monitor Arduino IDE / tab web lain yang connect ke COM3.');
                    showToast('❌ COM3 sedang dipakai aplikasi lain! Tutup Serial Monitor Arduino IDE dulu.');
                } else {
                    showToast("❌ Gagal terhubung ke Serial: " + msg);
                }
                if (serialPort && serialPort.readable) {
                    await disconnectDevice();
                } else {
                    serialPort = null;
                    connectionState = 'disconnected';
                    connectedMethod = null;
                    connectedInfo = {};
                    updateConnectionUI();
                }
            }
        }

        async function readSerialData() {
            try {
                const textDecoder = new TextDecoderStream();
                serialReadableClosed = serialPort.readable.pipeTo(textDecoder.writable).catch(() => {});
                serialReader = textDecoder.readable.getReader();

                let buffer = "";

                while (true) {
                    const { value, done } = await serialReader.read();
                    if (done) break;
                    
                    if (value) {
                        buffer += value;
                        let lines = buffer.split('\n');
                        buffer = lines.pop(); // Keep the incomplete line in the buffer
                        
                        for (let line of lines) {
                            line = line.trim();
                            if (line) {
                                console.log("[Robot] " + line);
                                lastSerialRxTime = performance.now();

                                // Auto-detect firmware protocol
                                if (line.includes('ROBOT ARM 6-DOF IK') || line.includes('Format Perintah Serial') || line.includes('Target XYZ(') || line.startsWith('ESP32: DONE')) {
                                    if (robotProtocol !== 'ik') {
                                        robotProtocol = 'ik';
                                        stopKeepAlive();
                                        updateProtocolBadge();
                                    }
                                } else if (line === 'READY' || line === 'MOVING') {
                                    if (robotProtocol !== 'legacy') {
                                        robotProtocol = 'legacy';
                                        updateProtocolBadge();
                                        if (!isRunning) startKeepAlive();
                                    }
                                }

                                // Log RX lines clearly (suppress idle legacy MOVING/DONE spam)
                                if (robotProtocol === 'ik' || (line !== 'MOVING' && line !== 'DONE') || isRunning) {
                                    serialLog('RX', line);
                                }

                                // Parse real angles reported by IK firmware: Sudut [B:90.0, S:43.1, E:178.9, WP:170.9]
                                const angleMatch = line.match(/\[B:([-\d.]+),\s*S:([-\d.]+),\s*E:([-\d.]+),\s*WP:([-\d.]+)\]/i);
                                if (angleMatch) {
                                    const b = Math.round(parseFloat(angleMatch[1]));
                                    const s = Math.round(parseFloat(angleMatch[2]));
                                    const e = Math.round(parseFloat(angleMatch[3]));
                                    const wp = Math.round(parseFloat(angleMatch[4]));
                                    if ([b, s, e, wp].every(Number.isFinite)) {
                                        robotState.b = b; robotState.s = s; robotState.e = e; robotState.wp = wp;
                                        updateServoUI(1, b);
                                        updateServoUI(2, s);
                                        updateServoUI(3, e);
                                        updateServoUI(4, wp);
                                    }
                                }

                                // Handle completion / errors
                                if (line === 'MOVING') {
                                    firmwareEmitsMoving = true;
                                    awaitingMovingAck = false;
                                } else if (line === 'ESP32: DONE' && serialDoneResolver) {
                                    const res = serialDoneResolver;
                                    serialDoneResolver = null;
                                    awaitingMovingAck = false;
                                    res();
                                } else if (line === 'DONE' && serialDoneResolver && (robotProtocol === 'ik' || !firmwareEmitsMoving || !awaitingMovingAck)) {
                                    const res = serialDoneResolver;
                                    serialDoneResolver = null;
                                    awaitingMovingAck = false;
                                    res();
                                } else if (line.startsWith('ERROR:') || line.includes('Format tidak dikenal')) {
                                    showToast('⚠️ ' + line);
                                    if (serialDoneResolver) {
                                        const res = serialDoneResolver;
                                        serialDoneResolver = null;
                                        awaitingMovingAck = false;
                                        res();
                                    }
                                }
                            }
                        }
                    }
                }
            } catch (error) {
                console.error("Read error:", error);
            } finally {
                if (serialReader) {
                    serialReader.releaseLock();
                    serialReader = null;
                }
            }
        }

        let isWritingSerial = false;
        async function sendRawSerialLine(line, label = 'TX') {
            if (!serialPort || !serialPort.writable) {
                serialLog('INFO', 'Port tidak bisa ditulis (belum terhubung)');
                return false;
            }
            let waitCount = 0;
            while (isWritingSerial && waitCount < 100) {
                await new Promise(r => setTimeout(r, 10));
                waitCount++;
            }
            let writer = null;
            try {
                isWritingSerial = true;
                const textEncoder = new TextEncoder();
                writer = serialPort.writable.getWriter();
                await writer.write(textEncoder.encode(String(line).trim() + '\n'));
                if (label) serialLog(label, String(line).trim());
                return true;
            } catch (error) {
                console.error("Write error:", error);
                serialLog('INFO', 'Gagal kirim: ' + error.message);
                return false;
            } finally {
                if (writer) {
                    try { writer.releaseLock(); } catch (e) {}
                }
                isWritingSerial = false;
            }
        }

        async function sendIKCommand(cmdLine, timeoutMs = 4500) {
            if (!serialPort || connectionState !== 'connected') return;
            awaitingMovingAck = false;
            const donePromise = new Promise((resolve) => {
                serialDoneResolver = resolve;
                setTimeout(() => {
                    if (serialDoneResolver === resolve) {
                        serialDoneResolver = null;
                        resolve();
                    }
                }, timeoutMs);
            });
            const ok = await sendRawSerialLine(cmdLine, 'TX');
            if (!ok) {
                if (serialDoneResolver) {
                    const res = serialDoneResolver;
                    serialDoneResolver = null;
                    res();
                }
                return;
            }
            await donePromise;
        }

        async function sendManualSerialCommand() {
            const input = document.getElementById('serialManualCmd');
            if (!input) return;
            const cmd = input.value.trim();
            if (!cmd) return;
            if (!serialPort || connectionState !== 'connected') {
                showToast('⚠️ Hubungkan ke USB Serial terlebih dahulu.');
                return;
            }
            await sendRawSerialLine(cmd, 'TX');
            input.value = '';
        }
        window.sendManualSerialCommand = sendManualSerialCommand;

        async function sendSerialCommand(isKeepAlive = false) {
            if (robotProtocol === 'ik') {
                return;
            }
            if (!serialPort || !serialPort.writable) {
                if (!isKeepAlive) serialLog('INFO', 'Port tidak bisa ditulis (writable = null)');
                return;
            }

            // Keep-alive dilewati jika ada pengiriman lain yang sedang berjalan
            if (isKeepAlive && isWritingSerial) return;

            // Pastikan semua nilai integer valid (firmware lama pakai sscanf "%d,..." == 8)
            const defaults = { b: 70, s: 10, e: 170, wp: 45, wr: 17, g: 0, sp: 5, hold: 0 };
            const toInt = (key, min, max) => {
                let v = Math.round(Number(robotState[key]));
                if (!Number.isFinite(v)) v = defaults[key];
                v = Math.max(min, Math.min(max, v));
                robotState[key] = v;
                return v;
            };
            const command = [
                toInt('b', 0, 180), toInt('s', 0, 180), toInt('e', 0, 180),
                toInt('wp', 0, 180), toInt('wr', 0, 180), toInt('g', 0, 180),
                toInt('sp', 1, 10), toInt('hold', 0, 60000)
            ].join(',');

            await sendRawSerialLine(command, isKeepAlive ? null : 'TX');
        }

        function simulateConnection(method, target) {
            connectionState = 'connecting';
            connectedMethod = method;
            updateConnectionUI();
            showToast('🔌 Connecting via ' + method + '...');

            // Simulate connection delay
            setTimeout(() => {
                connectionState = 'connected';
                connectedInfo = { method: method, target: target };
                updateConnectionUI();
                showToast('✅ Connected to ' + target + ' via ' + method + '!');
            }, 2000);
        }

        async function disconnectDevice() {
            stopKeepAlive();
            if (serialPort) {
                try {
                    if (serialReader) {
                        await serialReader.cancel().catch(() => {});
                        serialReader = null;
                    }
                    if (serialReadableClosed) {
                        await serialReadableClosed;
                        serialReadableClosed = null;
                    }
                    if (serialWriter) {
                        serialWriter.releaseLock();
                        serialWriter = null;
                    }
                    await serialPort.close();
                } catch (e) {
                    console.error("Error closing serial port:", e);
                }
                serialPort = null;
                serialLog('INFO', 'Port ditutup');
            }
            connectionState = 'disconnected';
            connectedMethod = null;
            connectedInfo = {};
            updateConnectionUI();
            showToast('🔌 Disconnected');
        }

        function refreshConnection() {
            const btn = document.getElementById('deviceRefresh');
            btn.classList.add('spinning');
            showToast('🔄 Refreshing connection...');
            setTimeout(() => {
                btn.classList.remove('spinning');
                showToast('✅ Connection refreshed');
            }, 1500);
        }

        function updateConnectionUI() {
            const dot = document.getElementById('connDot');
            const statusText = document.getElementById('connStatusText');
            const connectBtn = document.getElementById('hwConnectBtn');
            const deviceInfo = document.getElementById('hwDeviceInfo');
            const deviceName = document.getElementById('deviceName');
            const deviceType = document.getElementById('deviceType');

            dot.className = 'hw-conn-dot';

            if (connectionState === 'disconnected') {
                statusText.textContent = 'Disconnected';
                statusText.style.color = '#999';
                connectBtn.innerHTML = '🔌 Connect';
                connectBtn.className = 'hw-connect-btn';
                connectBtn.onclick = openConnModal;
                deviceInfo.style.display = 'none';
            } else if (connectionState === 'connecting') {
                dot.classList.add('connecting');
                statusText.textContent = 'Connecting...';
                statusText.style.color = '#FFB020';
                connectBtn.innerHTML = '⏳ Connecting...';
                connectBtn.disabled = true;
                deviceInfo.style.display = 'none';
            } else if (connectionState === 'connected') {
                dot.classList.add('connected');
                statusText.textContent = 'Connected';
                statusText.style.color = '#0fbd8c';
                connectBtn.innerHTML = '🔌 Disconnect';
                connectBtn.className = 'hw-connect-btn connected';
                connectBtn.disabled = false;
                connectBtn.onclick = disconnectDevice;
                deviceInfo.style.display = 'flex';
                deviceName.textContent = connectedInfo.target || 'POLMIND ARM';
                deviceType.textContent = 'via ' + (connectedInfo.method || 'Unknown');
            }
        }

        // Close connection modal on overlay click
        document.getElementById('connModal').addEventListener('click', (e) => {
            if (e.target === e.currentTarget) closeConnModal();
        });

        ['wifiDialog', 'hotspotDialog', 'ipDialog'].forEach(id => {
            document.getElementById(id).addEventListener('click', (e) => {
                if (e.target === e.currentTarget) closeSubDialog(id);
            });
        });

        // ======================================================================
        // 9. PYTHON CODE GENERATOR
        // ======================================================================
        let pythonPanelVisible = false;

        /**
         * Generate Python code from the current Blockly workspace.
         * Maps each custom block type to its equivalent Python code.
         */
        function generatePythonCode() {
            if (!workspace) return getDefaultPythonCode();

            const topBlocks = workspace.getTopBlocks(true);
            if (topBlocks.length === 0) return getDefaultPythonCode();

            let imports = new Set();
            imports.add('from uexplore_interfaces import Event');
            
            let globalCode = [];
            let functionDefs = [];
            let eventHandlers = [];

            topBlocks.forEach(block => {
                const result = blockToPython(block, 0, imports);
                if (result.trim()) {
                    // Check if this is a function definition
                    if (block.type && block.type.startsWith('custom_func_') && block.type.endsWith('_define')) {
                        functionDefs.push(result);
                    } else {
                        eventHandlers.push(result);
                    }
                }
            });

            // Build the final Python script
            let lines = [];

            // Imports
            imports.forEach(imp => lines.push(imp));
            lines.push('');

            // Check if we need time import
            let fullCode = eventHandlers.join('\n') + functionDefs.join('\n');
            if (fullCode.includes('time.sleep') || fullCode.includes('import time')) {
                if (!imports.has('import time')) {
                    lines.splice(1, 0, 'import time');
                }
            }

            // Function definitions
            if (functionDefs.length > 0) {
                lines.push('');
                functionDefs.forEach(fd => {
                    lines.push(fd);
                    lines.push('');
                });
            }

            // Wrap event handlers in on_start_event
            if (eventHandlers.length > 0) {
                lines.push('');
                lines.push('def on_start_event():');
                
                eventHandlers.forEach(handler => {
                    // Indent each line of the handler
                    const handlerLines = handler.split('\n').filter(l => l.trim() !== '');
                    handlerLines.forEach(hl => {
                        lines.push('    ' + hl);
                    });
                });

                lines.push('');
                lines.push('Event.register_start(on_start_event)');
            } else {
                lines.push('');
                lines.push('def on_start_event():');
                lines.push('    pass');
                lines.push('');
                lines.push('Event.register_start(on_start_event)');
            }

            return lines.join('\n');
        }

        function getDefaultPythonCode() {
            return `from uexplore_interfaces import Event


def on_start_event():
    pass

Event.register_start(on_start_event)`;
        }

        /**
         * Convert a single Blockly block (and its chain) to Python code.
         */
        function blockToPython(block, indent, imports) {
            if (!block) return '';

            const pad = '    '.repeat(indent);
            let code = '';

            switch (block.type) {
                // --- EVENTS ---
                case 'event_whenflagclicked':
                    // Process the chain after the event hat
                    code = chainToPython(block.getNextBlock(), indent, imports);
                    break;

                case 'event_whenkeypressed':
                    code = chainToPython(block.getNextBlock(), indent, imports);
                    break;

                // --- CONTROL ---
                case 'control_wait': {
                    const dur = valueToPython(block, 'DURATION', imports) || '1';
                    imports.add('import time');
                    code = `${pad}time.sleep(${dur})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'control_repeat': {
                    const times = valueToPython(block, 'TIMES', imports) || '5';
                    code = `${pad}for i in range(${times}):\n`;
                    const body = statementToPython(block, 'SUBSTACK', indent + 1, imports);
                    code += body || `${'    '.repeat(indent + 1)}pass\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'control_forever': {
                    code = `${pad}while True:\n`;
                    const body = statementToPython(block, 'SUBSTACK', indent + 1, imports);
                    code += body || `${'    '.repeat(indent + 1)}pass\n`;
                    // No chainToPython since forever has no next
                    break;
                }

                case 'control_if': {
                    const cond = valueToPython(block, 'CONDITION', imports) || 'True';
                    code = `${pad}if ${cond}:\n`;
                    const body = statementToPython(block, 'SUBSTACK', indent + 1, imports);
                    code += body || `${'    '.repeat(indent + 1)}pass\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'control_if_else': {
                    const cond = valueToPython(block, 'CONDITION', imports) || 'True';
                    code = `${pad}if ${cond}:\n`;
                    const bodyIf = statementToPython(block, 'SUBSTACK', indent + 1, imports);
                    code += bodyIf || `${'    '.repeat(indent + 1)}pass\n`;
                    code += `${pad}else:\n`;
                    const bodyElse = statementToPython(block, 'SUBSTACK2', indent + 1, imports);
                    code += bodyElse || `${'    '.repeat(indent + 1)}pass\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                // --- SENSING ---
                case 'sensing_timer':
                    imports.add('import time');
                    code = 'time.time()';
                    break;

                case 'sensing_reset_timer':
                    code = `${pad}timer_start = time.time()\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;

                case 'sensing_ask': {
                    const question = valueToPython(block, 'QUESTION', imports) || '""';
                    code = `${pad}answer = input(${question})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                // --- MOTION (Robot ARM) ---
                case 'arm_set_servo': {
                    const servoId = block.getFieldValue('SERVO_ID');
                    const angle = valueToPython(block, 'ANGLE', imports) || '90';
                    const servoNames = { '1': 'base', '2': 'shoulder', '3': 'elbow', '4': 'wrist_pitch', '5': 'wrist_roll' };
                    const name = servoNames[servoId] || `servo_${servoId}`;
                    code = `${pad}Event.set_servo(${servoId}, ${angle})  # ${name}\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'arm_gripper': {
                    const angle = valueToPython(block, 'STATE', imports) || '40';
                    code = `${pad}Event.set_servo(6, ${angle})  # gripper\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'arm_move_smooth': {
                    const servoId = block.getFieldValue('SERVO_ID');
                    const angle = valueToPython(block, 'ANGLE', imports) || '90';
                    const speed = valueToPython(block, 'SPEED', imports) || '50';
                    const servoNames = { '1': 'base', '2': 'shoulder', '3': 'elbow', '4': 'wrist_pitch', '5': 'wrist_roll', '6': 'gripper' };
                    const name = servoNames[servoId] || `servo_${servoId}`;
                    code = `${pad}Event.move_smooth(${servoId}, ${angle}, speed=${speed})  # ${name}\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'arm_home_position': {
                    code = `${pad}Event.go_home(speed=30)\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'arm_set_all_servos': {
                    const vals = [];
                    for (let i = 1; i <= 6; i++) {
                        vals.push(valueToPython(block, 'S' + i, imports) || '90');
                    }
                    const speed = valueToPython(block, 'SPEED', imports) || '50';
                    code = `${pad}Event.set_all_servos(${vals.join(', ')}, speed=${speed})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                // --- MECHANICAL ARM (uCode / Scratch style) ---
                case 'arm_mech_reset': {
                    code = `${pad}Event.arm_reset()\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'arm_ik_move_xyz': {
                    const x = valueToPython(block, 'X', imports) || '0';
                    const y = valueToPython(block, 'Y', imports) || '200';
                    const z = valueToPython(block, 'Z', imports) || '150';
                    code = `${pad}Event.move_xyz(x=${x}, y=${y}, z=${z})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'arm_ik_6dof_xyz': {
                    const x = valueToPython(block, 'X', imports) || '0';
                    const y = valueToPython(block, 'Y', imports) || '200';
                    const z = valueToPython(block, 'Z', imports) || '150';
                    const mode = block.getFieldValue('PITCH_MODE') || 'auto';
                    const p = valueToPython(block, 'P', imports) || '0';
                    const t = valueToPython(block, 'TIME', imports) || '1000';
                    if (mode === 'manual') {
                        code = `${pad}Event.move_xyz(x=${x}, y=${y}, z=${z}, pitch=${p}, duration_ms=${t})\n`;
                    } else {
                        code = `${pad}Event.move_xyz(x=${x}, y=${y}, z=${z}, duration_ms=${t})\n`;
                    }
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'arm_ik_persentase': {
                    const xp = valueToPython(block, 'XP', imports) || '0';
                    const yp = valueToPython(block, 'YP', imports) || '50';
                    const zp = valueToPython(block, 'ZP', imports) || '50';
                    const mode = block.getFieldValue('PITCH_MODE') || 'auto';
                    const p = valueToPython(block, 'P', imports) || '0';
                    const t = valueToPython(block, 'TIME', imports) || '1000';
                    const xExpr = `round((${xp} / 100) * ${IK_PERCENT_MAX.x})`;
                    const yExpr = `round((${yp} / 100) * ${IK_PERCENT_MAX.y})`;
                    const zExpr = `round((${zp} / 100) * ${IK_PERCENT_MAX.z})`;
                    code = `${pad}# IK Persentase: X=${xp}%, Y=${yp}%, Z=${zp}% (100% = ${IK_PERCENT_MAX.x}, ${IK_PERCENT_MAX.y}, ${IK_PERCENT_MAX.z} mm)\n`;
                    if (mode === 'manual') {
                        code += `${pad}Event.move_xyz(x=${xExpr}, y=${yExpr}, z=${zExpr}, pitch=${p}, duration_ms=${t})\n`;
                    } else {
                        code += `${pad}Event.move_xyz(x=${xExpr}, y=${yExpr}, z=${zExpr}, duration_ms=${t})\n`;
                    }
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'arm_ik_move_xyzp': {
                    const x = valueToPython(block, 'X', imports) || '0';
                    const y = valueToPython(block, 'Y', imports) || '180';
                    const z = valueToPython(block, 'Z', imports) || '100';
                    const p = valueToPython(block, 'P', imports) || '-90';
                    code = `${pad}Event.move_xyz(x=${x}, y=${y}, z=${z}, pitch=${p})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'arm_mech_set_axes': {
                    const j1 = valueToPython(block, 'JOINT1', imports) || '0';
                    const j2 = valueToPython(block, 'JOINT2', imports) || '0';
                    const j3 = valueToPython(block, 'JOINT3', imports) || '0';
                    const t = valueToPython(block, 'TIME', imports) || '400';
                    code = `${pad}Event.set_axis_angles(joint1=${j1}, joint2=${j2}, joint3=${j3}, time_ms=${t})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'arm_mech_set_single_axis': {
                    const joint = block.getFieldValue('JOINT') || '1';
                    const angle = valueToPython(block, 'ANGLE', imports) || '0';
                    const t = valueToPython(block, 'TIME', imports) || '400';
                    code = `${pad}Event.set_axis_angle(joint=${joint}, angle=${angle}, time_ms=${t})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'arm_mech_move_polar': {
                    const r = valueToPython(block, 'R', imports) || '24';
                    const h = valueToPython(block, 'H', imports) || '0';
                    const th = valueToPython(block, 'THETA', imports) || '0';
                    const t = valueToPython(block, 'TIME', imports) || '600';
                    code = `${pad}Event.move_polar(r=${r}, h=${h}, theta=${th}, runtime_ms=${t})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'arm_mech_set_gripper_angle': {
                    const angle = valueToPython(block, 'ANGLE', imports) || '0';
                    code = `${pad}Event.set_gripper_angle(${angle})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'arm_mech_gripper_action': {
                    const act = block.getFieldValue('ACTION') || 'open';
                    code = `${pad}Event.gripper("${act}")\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'arm_mech_gripper_status': {
                    const st = block.getFieldValue('STATUS') || 'open';
                    code = `(Event.get_gripper_status() == "${st}")`;
                    break;
                }

                case 'arm_mech_select_actions': {
                    const act = block.getFieldValue('ACTION') || 'wave';
                    code = `${pad}Event.arm_action("${act}")\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                // --- TELEMATIK SUDUT (Kinematic Math) ---
                case 'math_angle_from_sin': {
                    imports.add('import math');
                    const val = valueToPython(block, 'VALUE', imports) || '0';
                    code = `math.degrees(math.asin(max(-1, min(1, ${val}))))`;
                    break;
                }

                case 'math_angle_from_cos': {
                    imports.add('import math');
                    const val = valueToPython(block, 'VALUE', imports) || '0';
                    code = `math.degrees(math.acos(max(-1, min(1, ${val}))))`;
                    break;
                }

                case 'math_angle_from_tan': {
                    imports.add('import math');
                    const val = valueToPython(block, 'VALUE', imports) || '0';
                    code = `math.degrees(math.atan(${val}))`;
                    break;
                }

                case 'math_trig_of_angle': {
                    imports.add('import math');
                    const func = block.getFieldValue('FUNC');
                    const angle = valueToPython(block, 'ANGLE', imports) || '0';
                    code = `math.${func}(math.radians(${angle}))`;
                    break;
                }

                case 'math_deg_rad_convert': {
                    imports.add('import math');
                    const mode = block.getFieldValue('MODE');
                    const val = valueToPython(block, 'VALUE', imports) || '0';
                    code = mode === 'DEG_TO_RAD' ? `math.radians(${val})` : `math.degrees(${val})`;
                    break;
                }

                case 'math_angle_between_points': {
                    imports.add('import math');
                    const x1 = valueToPython(block, 'X1', imports) || '0';
                    const y1 = valueToPython(block, 'Y1', imports) || '0';
                    const x2 = valueToPython(block, 'X2', imports) || '0';
                    const y2 = valueToPython(block, 'Y2', imports) || '0';
                    code = `math.degrees(math.atan2((${y2}) - (${y1}), (${x2}) - (${x1})))`;
                    break;
                }

                case 'math_distance_points': {
                    imports.add('import math');
                    const x1 = valueToPython(block, 'X1', imports) || '0';
                    const y1 = valueToPython(block, 'Y1', imports) || '0';
                    const x2 = valueToPython(block, 'X2', imports) || '0';
                    const y2 = valueToPython(block, 'Y2', imports) || '0';
                    code = `math.sqrt(((${x2}) - (${x1}))**2 + ((${y2}) - (${y1}))**2)`;
                    break;
                }

                case 'math_clamp_angle': {
                    const angle = valueToPython(block, 'ANGLE', imports) || '90';
                    const minA = valueToPython(block, 'MIN_ANGLE', imports) || '0';
                    const maxA = valueToPython(block, 'MAX_ANGLE', imports) || '180';
                    code = `max(${minA}, min(${maxA}, ${angle}))`;
                    break;
                }

                case 'math_map_angle': {
                    const val = valueToPython(block, 'VALUE', imports) || '0';
                    const fMin = valueToPython(block, 'FROM_MIN', imports) || '0';
                    const fMax = valueToPython(block, 'FROM_MAX', imports) || '1023';
                    const tMin = valueToPython(block, 'TO_MIN', imports) || '0';
                    const tMax = valueToPython(block, 'TO_MAX', imports) || '180';
                    code = `(${tMin} + (${val} - ${fMin}) * (${tMax} - ${tMin}) / (${fMax} - ${fMin}))`;
                    break;
                }

                case 'math_ik_2link': {
                    imports.add('import math');
                    const tx = valueToPython(block, 'TARGET_X', imports) || '10';
                    const ty = valueToPython(block, 'TARGET_Y', imports) || '10';
                    const l1 = valueToPython(block, 'L1', imports) || '10';
                    const l2 = valueToPython(block, 'L2', imports) || '10';
                    const speed = valueToPython(block, 'SPEED', imports) || '50';
                    code = `${pad}Event.ik_move_2link(${tx}, ${ty}, ${l1}, ${l2}, speed=${speed})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'math_servo_oscillate': {
                    imports.add('import math');
                    const servoId = block.getFieldValue('SERVO_ID');
                    const center = valueToPython(block, 'CENTER', imports) || '90';
                    const amplitude = valueToPython(block, 'AMPLITUDE', imports) || '45';
                    const cycles = valueToPython(block, 'CYCLES', imports) || '3';
                    const speed = valueToPython(block, 'SPEED', imports) || '50';
                    code = `${pad}Event.servo_oscillate(${servoId}, center=${center}, amplitude=${amplitude}, cycles=${cycles}, speed=${speed})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'math_circular_motion': {
                    imports.add('import math');
                    const c1 = valueToPython(block, 'CENTER_S1', imports) || '90';
                    const c2 = valueToPython(block, 'CENTER_S2', imports) || '90';
                    const r = valueToPython(block, 'RADIUS', imports) || '30';
                    const steps = valueToPython(block, 'STEPS', imports) || '36';
                    const speed = valueToPython(block, 'SPEED', imports) || '50';
                    code = `${pad}Event.circular_motion(center_base=${c1}, center_shoulder=${c2}, radius=${r}, steps=${steps}, speed=${speed})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                // --- LOOKS ---
                case 'looks_print': {
                    const msg = valueToPython(block, 'MSG', imports) || '""';
                    code = `${pad}print(${msg})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'looks_set_led': {
                    const color = valueToPython(block, 'COLOR', imports) || '"#00ff00"';
                    code = `${pad}Event.set_led(${color})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                // --- SOUND ---
                case 'sound_beep': {
                    const freq = valueToPython(block, 'FREQ', imports) || '1000';
                    const dur = valueToPython(block, 'DUR', imports) || '500';
                    code = `${pad}Event.beep(freq=${freq}, duration=${dur})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                // --- CLONE (Save/Restore Pose) ---
                case 'clone_save_pose': {
                    const name = valueToPython(block, 'NAME', imports) || '"pose1"';
                    code = `${pad}Event.save_pose(${name})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'clone_restore_pose': {
                    const name = valueToPython(block, 'NAME', imports) || '"pose1"';
                    code = `${pad}Event.restore_pose(${name})\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                // --- IMAGE ---
                case 'image_capture': {
                    code = `${pad}Event.capture_snapshot()\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                // --- PHYSICS ---
                case 'physics_read_sensor': {
                    const pin = valueToPython(block, 'PIN', imports) || '0';
                    code = `Event.read_sensor(${pin})`;
                    break;
                }

                // --- OPERATORS ---
                case 'math_number':
                    code = String(block.getFieldValue('NUM'));
                    break;

                case 'text':
                    code = `"${block.getFieldValue('TEXT')}"`;
                    break;

                case 'math_arithmetic': {
                    const a = valueToPython(block, 'A', imports) || '0';
                    const b = valueToPython(block, 'B', imports) || '0';
                    const opMap = { 'ADD': '+', 'MINUS': '-', 'MULTIPLY': '*', 'DIVIDE': '/', 'POWER': '**' };
                    const op = opMap[block.getFieldValue('OP')] || '+';
                    code = `(${a} ${op} ${b})`;
                    break;
                }

                case 'math_random_int': {
                    imports.add('import random');
                    const from = valueToPython(block, 'FROM', imports) || '1';
                    const to = valueToPython(block, 'TO', imports) || '180';
                    code = `random.randint(${from}, ${to})`;
                    break;
                }

                case 'logic_compare': {
                    const a = valueToPython(block, 'A', imports) || '0';
                    const b = valueToPython(block, 'B', imports) || '0';
                    const opMap = { 'EQ': '==', 'NEQ': '!=', 'LT': '<', 'LTE': '<=', 'GT': '>', 'GTE': '>=' };
                    const op = opMap[block.getFieldValue('OP')] || '==';
                    code = `(${a} ${op} ${b})`;
                    break;
                }

                case 'logic_operation': {
                    const a = valueToPython(block, 'A', imports) || 'True';
                    const b = valueToPython(block, 'B', imports) || 'True';
                    const op = block.getFieldValue('OP') === 'AND' ? 'and' : 'or';
                    code = `(${a} ${op} ${b})`;
                    break;
                }

                case 'logic_negate': {
                    const val = valueToPython(block, 'BOOL', imports) || 'True';
                    code = `not ${val}`;
                    break;
                }

                case 'colour_picker':
                    code = `"${block.getFieldValue('COLOUR')}"`;
                    break;

                // --- VARIABLES ---
                case 'variables_get': {
                    const varName = block.getField('VAR') ? block.getField('VAR').getText() : 'x';
                    code = varName.replace(/[^a-zA-Z0-9_]/g, '_');
                    break;
                }

                case 'variables_set': {
                    const varName = block.getField('VAR') ? block.getField('VAR').getText() : 'x';
                    const val = valueToPython(block, 'VALUE', imports) || '0';
                    code = `${pad}${varName.replace(/[^a-zA-Z0-9_]/g, '_')} = ${val}\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                case 'math_change': {
                    const varName = block.getField('VAR') ? block.getField('VAR').getText() : 'x';
                    const delta = valueToPython(block, 'DELTA', imports) || '1';
                    const safeName = varName.replace(/[^a-zA-Z0-9_]/g, '_');
                    code = `${pad}${safeName} += ${delta}\n`;
                    code += chainToPython(block.getNextBlock(), indent, imports);
                    break;
                }

                default: {
                    // Handle custom function definition blocks
                    if (block.type && block.type.startsWith('custom_func_') && block.type.endsWith('_define')) {
                        const funcDef = customFunctions.find(f => f.id + '_define' === block.type);
                        if (funcDef) {
                            const argNames = funcDef.params.map(p => p.name.replace(/[^a-zA-Z0-9_]/g, '_'));
                            const safeFuncName = funcDef.name.replace(/[^a-zA-Z0-9_]/g, '_');
                            code = `${pad}def ${safeFuncName}(${argNames.join(', ')}):\n`;
                            const body = statementToPython(block, 'STACK', indent + 1, imports);
                            code += body || `${'    '.repeat(indent + 1)}pass\n`;
                        }
                    }
                    // Handle custom function call blocks
                    else if (block.type && block.type.startsWith('custom_func_') && block.type.endsWith('_call')) {
                        const funcDef = customFunctions.find(f => f.id + '_call' === block.type);
                        if (funcDef) {
                            const safeFuncName = funcDef.name.replace(/[^a-zA-Z0-9_]/g, '_');
                            const args = funcDef.params.map(p => {
                                const argKey = 'ARG_' + p.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
                                return valueToPython(block, argKey, imports) || (p.type === 'boolean' ? 'False' : '0');
                            });
                            code = `${pad}${safeFuncName}(${args.join(', ')})\n`;
                            code += chainToPython(block.getNextBlock(), indent, imports);
                        }
                    }
                    // Handle Blockly built-in procedure blocks
                    else if (block.type === 'procedures_defnoreturn' || block.type === 'procedures_defreturn') {
                        const funcName = block.getFieldValue('NAME') || 'my_function';
                        const safeName = funcName.replace(/[^a-zA-Z0-9_]/g, '_');
                        const args = block.arguments_ || [];
                        code = `${pad}def ${safeName}(${args.join(', ')}):\n`;
                        const body = statementToPython(block, 'STACK', indent + 1, imports);
                        code += body || `${'    '.repeat(indent + 1)}pass\n`;
                        if (block.type === 'procedures_defreturn') {
                            const retVal = valueToPython(block, 'RETURN', imports) || 'None';
                            code += `${'    '.repeat(indent + 1)}return ${retVal}\n`;
                        }
                    }
                    else if (block.type === 'procedures_callnoreturn' || block.type === 'procedures_callreturn') {
                        const funcName = block.getFieldValue('NAME') || 'my_function';
                        const safeName = funcName.replace(/[^a-zA-Z0-9_]/g, '_');
                        const args = [];
                        for (let i = 0; i < (block.arguments_ ? block.arguments_.length : 0); i++) {
                            args.push(valueToPython(block, 'ARG' + i, imports) || '0');
                        }
                        if (block.type === 'procedures_callreturn') {
                            code = `${safeName}(${args.join(', ')})`;
                        } else {
                            code = `${pad}${safeName}(${args.join(', ')})\n`;
                            code += chainToPython(block.getNextBlock(), indent, imports);
                        }
                    }
                    else {
                        // Unknown block - add comment
                        code = `${pad}# [block: ${block.type}]\n`;
                        code += chainToPython(block.getNextBlock(), indent, imports);
                    }
                    break;
                }
            }

            return code;
        }

        /**
         * Get the Python code for a value input on a block.
         */
        function valueToPython(block, inputName, imports) {
            const targetBlock = block.getInputTargetBlock(inputName);
            if (!targetBlock) return null;
            return blockToPython(targetBlock, 0, imports);
        }

        /**
         * Get the Python code for a statement input (body of if/loop/etc).
         */
        function statementToPython(block, inputName, indent, imports) {
            const firstBlock = block.getInputTargetBlock(inputName);
            if (!firstBlock) return '';
            return chainToPython(firstBlock, indent, imports);
        }

        /**
         * Convert a chain of blocks (following nextConnection) to Python code.
         */
        function chainToPython(block, indent, imports) {
            let code = '';
            let current = block;
            while (current) {
                code += blockToPython(current, indent, imports);
                current = current.getNextBlock();
                // Prevent double-processing: blockToPython already calls getNextBlock() for statement blocks
                // So we break here to avoid duplication
                break;
            }
            return code;
        }

        // ======================================================================
        // 10. PYTHON PANEL UI MANAGEMENT
        // ======================================================================

        /**
         * Update the Python tab badge with the number of active user blocks.
         */
        function updateWorkspaceBlockBadge() {
            const badge = document.getElementById('pythonBlockCount');
            if (!badge || !workspace) return;
            const count = workspace.getAllBlocks(false).filter(b => !b.isShadow()).length;
            badge.textContent = String(count);
        }

        /**
         * Switch between Code (Blockly) and Python views from top workspace tabs.
         */
        function switchWorkspaceTab(tab) {
            const panel = document.getElementById('pythonPanel');
            const codeBtn = document.getElementById('tabCodeBtn');
            const pyBtn = document.getElementById('tabPythonBtn');
            const showPython = tab === 'python';

            pythonPanelVisible = showPython;

            if (codeBtn) codeBtn.classList.toggle('active', !showPython);
            if (pyBtn) pyBtn.classList.toggle('active', showPython);

            if (panel) {
                panel.classList.toggle('show', showPython);
                if (!showPython) panel.classList.remove('fullscreen');
            }

            if (showPython) {
                refreshPythonCode();
            } else if (workspace) {
                setTimeout(() => Blockly.svgResize(workspace), 20);
            }
        }

        /**
         * Toggle the Python code panel visibility.
         */
        function togglePythonPanel() {
            switchWorkspaceTab(pythonPanelVisible ? 'code' : 'python');
        }

        /**
         * Toggle fullscreen mode for the Python panel.
         */
        function togglePythonFullscreen() {
            const panel = document.getElementById('pythonPanel');
            const btn = document.getElementById('pythonFullscreenBtn');
            panel.classList.toggle('fullscreen');
            btn.textContent = panel.classList.contains('fullscreen') ? '⛶' : '⛶';
        }

        /**
         * Apply basic Python syntax highlighting to code text.
         */
        function highlightPython(code) {
            // Escape HTML
            let html = code
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');

            // Comments (# ...)
            html = html.replace(/(#[^\n]*)/g, '<span class="py-comment">$1</span>');

            // Strings (double and single quoted, including triple-quoted)
            html = html.replace(/("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g, (match) => {
                // Don't highlight if inside a comment
                return `<span class="py-string">${match}</span>`;
            });

            // Keywords
            const keywords = ['def', 'class', 'if', 'elif', 'else', 'for', 'while', 'return', 'import', 'from',
                'as', 'try', 'except', 'finally', 'with', 'pass', 'break', 'continue', 'and', 'or', 'not',
                'in', 'is', 'True', 'False', 'None', 'lambda', 'yield', 'global', 'nonlocal', 'raise', 'del',
                'assert'];
            keywords.forEach(kw => {
                const regex = new RegExp(`\\b(${kw})\\b`, 'g');
                html = html.replace(regex, '<span class="py-keyword">$1</span>');
            });

            // Built-in functions
            const builtins = ['print', 'range', 'len', 'int', 'float', 'str', 'list', 'dict', 'set',
                'input', 'type', 'abs', 'max', 'min', 'round', 'enumerate', 'zip', 'map', 'filter',
                'sorted', 'reversed', 'sum', 'any', 'all', 'open', 'super', 'isinstance'];
            builtins.forEach(fn => {
                const regex = new RegExp(`\\b(${fn})\\b(?=\\()`, 'g');
                html = html.replace(regex, '<span class="py-builtin">$1</span>');
            });

            // Numbers
            html = html.replace(/\b(\d+\.?\d*)\b/g, '<span class="py-number">$1</span>');

            // Function definitions (after 'def' keyword)
            html = html.replace(/(<span class="py-keyword">def<\/span>\s+)(\w+)/g, '$1<span class="py-function">$2</span>');

            return html;
        }

        /**
         * Refresh the Python code display based on current workspace.
         */
        function refreshPythonCode() {
            const code = generatePythonCode();
            const codeEl = document.getElementById('pythonCodeContent');
            const lineNumEl = document.getElementById('pythonLineNumbers');

            // Apply syntax highlighting
            const highlighted = highlightPython(code);
            codeEl.innerHTML = `<code>${highlighted}</code>`;

            // Update line numbers
            const lines = code.split('\n');
            lineNumEl.innerHTML = lines.map((_, i) => `<span>${i + 1}</span>`).join('');
        }

        /**
         * Copy the current Python code to clipboard.
         */
        function copyPythonCode() {
            const code = generatePythonCode();
            navigator.clipboard.writeText(code).then(() => {
                showToast('📋 Kode Python berhasil disalin!');
            }).catch(() => {
                // Fallback for older browsers
                const textarea = document.createElement('textarea');
                textarea.value = code;
                document.body.appendChild(textarea);
                textarea.select();
                document.execCommand('copy');
                document.body.removeChild(textarea);
                showToast('📋 Kode Python berhasil disalin!');
            });
        }

        /**
         * Download the current Python code as a .py file.
         */
        async function downloadPythonCode() {
            const code = generatePythonCode();
            const workName = document.getElementById('saveWorkName')?.value || 'robot_arm';
            const filename = workName.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase() + '.py';

            try {
                if (window.showSaveFilePicker) {
                    const handle = await window.showSaveFilePicker({
                        suggestedName: filename,
                        types: [{
                            description: 'Python Script',
                            accept: { 'text/x-python': ['.py'] },
                        }],
                    });
                    const writable = await handle.createWritable();
                    await writable.write(code);
                    await writable.close();
                    showToast('💾 Script Python berhasil disimpan!');
                } else {
                    const blob = new Blob([code], { type: 'text/x-python' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = filename;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                    showToast('💾 Script Python berhasil diunduh!');
                }
            } catch (err) {
                if (err.name !== 'AbortError') {
                    console.error('Download Python failed:', err);
                    showToast('❌ Gagal menyimpan: ' + err.message);
                }
            }
        }

        /**
         * Listen to workspace changes to auto-refresh Python code when panel is open.
         */
        window.addEventListener('DOMContentLoaded', () => {
            // Wait for workspace initialization
            const waitForWorkspace = setInterval(() => {
                if (workspace) {
                    clearInterval(waitForWorkspace);
                    workspace.addChangeListener((event) => {
                        if (event.type !== Blockly.Events.UI) {
                            updateWorkspaceBlockBadge();
                        }
                        // Only refresh for meaningful changes
                        if (pythonPanelVisible && event.type !== Blockly.Events.UI) {
                            // Debounce the refresh
                            clearTimeout(window._pythonRefreshTimer);
                            window._pythonRefreshTimer = setTimeout(refreshPythonCode, 300);
                        }
                    });
                }
            }, 200);
        });

        // Explicitly attach global runners for UI buttons
        window.runCode = runCode;
        window.stopCode = stopCode;
        window.emergencyStopHardware = emergencyStopHardware;

