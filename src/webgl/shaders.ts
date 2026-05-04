export const lineVertShader = `#version 300 es
layout(location = 0) in vec2 a_position;
layout(location = 1) in vec4 a_color;
layout(location = 2) in float a_length; // Accumulated length for dashing
layout(location = 3) in vec2 a_dash; // [dashOn, dashTotal]

uniform mat3 u_matrix;

out vec4 v_color;
out float v_length;
out vec2 v_dash;

void main() {
    vec3 pos = u_matrix * vec3(a_position, 1.0);
    gl_Position = vec4(pos.xy, 0.0, 1.0);
    v_color = a_color;
    v_length = a_length;
    v_dash = a_dash;
}
`;

export const lineFragShader = `#version 300 es
precision mediump float;

in vec4 v_color;
in float v_length;
in vec2 v_dash;

out vec4 outColor;

void main() {
    if (v_dash.y > 0.0) {
        float m = mod(v_length, v_dash.y);
        if (m > v_dash.x) {
            discard;
        }
    }
    outColor = v_color;
}
`;

export const solidVertShader = `#version 300 es
layout(location = 0) in vec2 a_position;
layout(location = 1) in vec4 a_color;

uniform mat3 u_matrix;

out vec4 v_color;

void main() {
    vec3 pos = u_matrix * vec3(a_position, 1.0);
    gl_Position = vec4(pos.xy, 0.0, 1.0);
    v_color = a_color;
}
`;

export const solidFragShader = `#version 300 es
precision mediump float;

in vec4 v_color;

out vec4 outColor;

void main() {
    outColor = v_color;
}
`;

export const pointVertShader = `#version 300 es
layout(location = 0) in vec2 a_position;
layout(location = 1) in vec4 a_color;
layout(location = 2) in float a_size;

uniform mat3 u_matrix;
uniform float u_zoom;

out vec4 v_color;

void main() {
    vec3 pos = u_matrix * vec3(a_position, 1.0);
    gl_Position = vec4(pos.xy, 0.0, 1.0);
    v_color = a_color;
    // Scale points by pixel ratio or fixed
    gl_PointSize = max(1.0, a_size * u_zoom);
}
`;

export const pointFragShader = `#version 300 es
precision mediump float;

in vec4 v_color;
out vec4 outColor;

void main() {
    // Make it circular
    vec2 coord = gl_PointCoord - vec2(0.5);
    if (length(coord) > 0.5) {
        discard;
    }
    outColor = v_color;
}
`;

export const gridVertShader = `#version 300 es
layout(location = 0) in vec2 a_position;
out vec2 v_worldPos;
uniform mat3 u_inverseMatrix;

void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
    // Un-project screen coords to world coords to draw grid
    vec3 worldPos = u_inverseMatrix * vec3(a_position, 1.0);
    v_worldPos = worldPos.xy;
}
`;

export const gridFragShader = `#version 300 es
precision mediump float;

in vec2 v_worldPos;
out vec4 outColor;
uniform float u_zoom;

void main() {
    // 5x5 Grid spacing
    float gridSpacing = 5.0;
    
    // Line thickness based on zoom, fixed in pixel space roughly
    float lineThickness = 0.05 / u_zoom;
    
    vec2 gridMod = mod(v_worldPos, gridSpacing);
    
    // We want a line if gridMod < lineThickness
    if (gridMod.x < lineThickness || gridMod.y < lineThickness) {
        outColor = vec4(0.0, 0.102, 0.149, 1.0); // #001A26
    } else {
        discard;
    }
}
`;
