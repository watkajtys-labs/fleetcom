export const VS_TRACK = `#version 300 es
in vec2 a_position;
in float a_hdg;
in float a_spd;
in float a_type;
in float a_isCoasting;
in float a_isHooked;
in float a_isFighter;
in float a_isWeapon;

uniform float u_elapsed;
uniform vec3 u_camera; // x, y, zoom

out float v_type;
out float v_isCoasting;
out float v_isHooked;

void main() {
    float rad = a_hdg * 3.14159265 / 180.0;
    float sinH = sin(rad);
    float cosH = cos(rad);
    float spdNmSec = a_spd / 3600.0;
    
    vec2 currentPos = a_position + vec2(sinH, -cosH) * (spdNmSec * u_elapsed);
    vec2 ndc = (currentPos - u_camera.xy) * (u_camera.z / 50.0);
    ndc.y = -ndc.y; // WebGL Y is up
    
    gl_Position = vec4(ndc, 0.0, 1.0);
    
    // Size logic
    if (a_isWeapon > 0.5) {
        gl_PointSize = 16.0;
    } else {
        gl_PointSize = 32.0;
    }
    
    v_type = a_type;
    v_isCoasting = a_isCoasting;
    v_isHooked = a_isHooked;
}
`;

export const FS_TRACK = `#version 300 es
precision highp float;

in float v_type;
in float v_isCoasting;
in float v_isHooked;

out vec4 fragColor;

void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    p.y = -p.y; // match SVG coord system locally

    int type = int(v_type + 0.5);
    vec3 color = vec3(1.0, 1.0, 0.0);
    float d = 1.0;
    
    if (type <= 1) { // FRIEND (Green, half circle)
        color = vec3(0.0, 1.0, 0.2); // #00FF33
        float d1 = length(p) - 0.6;
        d = max(d1, -p.y);
    } else if (type == 2) { // HOSTILE (Red, diamond)
        color = vec3(1.0, 0.0, 0.0); // #FF0000
        vec2 abs_p = abs(p);
        d = (abs_p.x + abs_p.y) * 0.7071 - 0.5;
    } else if (type == 3) { // NEUTRAL (Cyan, square)
        color = vec3(0.0, 1.0, 1.0); // #00FFFF
        vec2 dbox = abs(p) - vec2(0.5);
        d = length(max(dbox, 0.0)) + min(max(dbox.x, dbox.y), 0.0);
    } else { // UNKNOWN/PENDING (Yellow, dome)
        color = vec3(1.0, 1.0, 0.0); // #FFFF00
        vec2 dbox = abs(p) - vec2(0.5, 0.5);
        float d1 = length(max(dbox, 0.0)) + min(max(dbox.x, dbox.y), 0.0);
        float cut = (abs(p.x) + p.y) * 0.7071 - 0.4;
        d = max(d1, cut);
    }

    float stroke = abs(d) - 0.1;
    float a = smoothstep(0.05, -0.05, stroke);
    
    // isHooked rectangle highlight
    if (v_isHooked > 0.5) {
        vec2 dbox2 = abs(p) - vec2(0.85);
        float d2 = length(max(dbox2, 0.0)) + min(max(dbox2.x, dbox2.y), 0.0);
        float stroke2 = abs(d2) - 0.05;
        float a2 = smoothstep(0.05, -0.05, stroke2);
        if (a2 > 0.1) {
            fragColor = vec4(0.0, 1.0, 1.0, a2 * 0.6); // Cyan hook box
            return;
        }
    }

    if (a < 0.1) discard;
    
    float alpha = v_isCoasting > 0.5 ? 0.5 : 1.0;
    
    // Dashed effect for coasting
    if (v_isCoasting > 0.5) {
        // use angle for dash
        float angle = atan(p.y, p.x);
        if (sin(angle * 8.0) > 0.0) discard;
    }

    fragColor = vec4(color, alpha * a);
}
`;

export const VS_VECTOR = `#version 300 es
in vec2 a_position;
in float a_hdg;
in float a_spd;
in float a_type;
in float a_isCoasting;
in float a_isEnd;

uniform float u_elapsed;
uniform vec3 u_camera; // x, y, zoom

out float v_type;
out float v_isCoasting;

void main() {
    float rad = a_hdg * 3.14159265 / 180.0;
    float sinH = sin(rad);
    float cosH = cos(rad);
    float spdNmSec = a_spd / 3600.0;
    
    vec2 currentPos = a_position + vec2(sinH, -cosH) * (spdNmSec * u_elapsed);
    
    if (a_isEnd > 0.5) {
        float vectorLength = min(4.0, (a_spd / 3600.0) * 10.0);
        currentPos += vec2(sinH, -cosH) * vectorLength;
    } else {
        currentPos += vec2(sinH, -cosH) * (0.8 / u_camera.z); 
    }
    
    vec2 ndc = (currentPos - u_camera.xy) * (u_camera.z / 50.0);
    ndc.y = -ndc.y;
    gl_Position = vec4(ndc, 0.0, 1.0);
    v_type = a_type;
    v_isCoasting = a_isCoasting;
}
`;

export const FS_VECTOR = `#version 300 es
precision highp float;
in float v_type;
in float v_isCoasting;
out vec4 fragColor;
void main() {
    int type = int(v_type + 0.5);
    vec3 color = vec3(1.0, 1.0, 0.0);
    if (type <= 1) color = vec3(0.0, 1.0, 0.2);
    else if (type == 2) color = vec3(1.0, 0.0, 0.0);
    else if (type == 3) color = vec3(0.0, 1.0, 1.0);
    
    // dash effect would require line distance, we can just do opacity for now
    fragColor = vec4(color, 0.4);
}
`;

export const VS_GRID = `#version 300 es
in vec2 a_position;
out vec2 v_pos;
void main() {
    v_pos = a_position;
    gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

export const FS_GRID = `#version 300 es
precision highp float;
in vec2 v_pos;
uniform vec3 u_camera; // x, y, zoom
uniform vec2 u_resolution;
out vec4 fragColor;
void main() {
    // v_pos is -1 to 1.
    // map to world:
    vec2 ndc = vec2(v_pos.x, -v_pos.y);
    vec2 worldPos = ndc * (50.0 / u_camera.z) + u_camera.xy;
    
    vec2 gridMod = mod(worldPos, 5.0);
    float thickness = max(0.05 / u_camera.z, 0.05);
    
    if (gridMod.x < thickness || gridMod.y < thickness) {
        fragColor = vec4(0.0, 0.1, 0.15, 1.0); // #001A26
    } else {
        fragColor = vec4(0.0, 0.019, 0.039, 1.0); // #00050A
    }
}
`;

export const VS_HISTORY = `#version 300 es
in vec2 a_position;
in float a_type;
in float a_opacity;

uniform vec3 u_camera; // x, y, zoom

out float v_type;
out float v_opacity;

void main() {
    vec2 ndc = (a_position - u_camera.xy) * (u_camera.z / 50.0);
    ndc.y = -ndc.y;
    gl_Position = vec4(ndc, 0.0, 1.0);
    gl_PointSize = max(2.0, 4.0 * u_camera.z);
    v_type = a_type;
    v_opacity = a_opacity;
}
`;

export const FS_HISTORY = `#version 300 es
precision highp float;
in float v_type;
in float v_opacity;
out vec4 fragColor;
void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    if (length(p) > 1.0) discard;
    
    int type = int(v_type + 0.5);
    vec3 color = vec3(1.0, 1.0, 0.0);
    if (type <= 1) color = vec3(0.0, 1.0, 0.2);
    else if (type == 2) color = vec3(1.0, 0.0, 0.0);
    else if (type == 3) color = vec3(0.0, 1.0, 1.0);
    
    fragColor = vec4(color, v_opacity);
}
`;
