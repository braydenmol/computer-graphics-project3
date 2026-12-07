#version 300 es
// basic.frag — STUDENT FILE. Decides the color of each pixel.
// Implements Blinn-Phong lighting with directional and point lights.
precision highp float;

in vec2 vTexCoord;
in vec3 vWorldNormal;   // interpolated normals are no longer unit length: normalize() before use
in vec3 vWorldPosition;

uniform sampler2D uTexture;
uniform bool uHasTexture;     // false if the model has no texture coordinates
uniform vec3 uFallbackColor;  // used when uHasTexture is false
uniform float uTime;          // seconds, wraps around every 1000 s (see main.js)
uniform float uEffectStrength;
uniform float uAnimationSpeed;


// Camera
uniform vec3 uCameraPosition;

// Ambient light
uniform float uAmbientStrength;

// Directional light
uniform vec3 uDirectionalDirection;
uniform vec3 uDirectionalColor;
uniform float uDirectionalIntensity;

// Point light
uniform vec3 uPointPosition;
uniform vec3 uPointColor;
uniform float uPointIntensity;

// Material
uniform float uShininess;
uniform float uSpecularStrength;

out vec4 fragColor;

vec3 calculateLight(
    vec3 normal,
    vec3 lightDirection,
    vec3 viewDirection,
    vec3 lightColor,
    vec3 baseColor,
    float intensity
) {
    // Diffuse lighting
    float diffuse = max(dot(normal, lightDirection), 0.0);

    // Blinn-Phong specular lighting
    vec3 halfway = normalize(lightDirection + viewDirection);

    float specular = 0.0;

    if (diffuse > 0.0) {
        specular = pow(max(dot(normal, halfway), 0.0), uShininess);
    }

    vec3 diffuseColor = diffuse * baseColor * lightColor;
    vec3 specularColor = specular * uSpecularStrength * lightColor;

    return (diffuseColor + specularColor) * intensity;
}

void main() {
  //base color for the pixel comes from the texture, if a texture is present
  //  else a fallback color
  vec3 baseColor = uHasTexture ? texture(uTexture, vTexCoord).rgb : uFallbackColor;

  // Calculate surface normal and viewing direction
  vec3 normal = normalize(vWorldNormal);
  vec3 viewDirection = normalize(uCameraPosition - vWorldPosition);

  // Ambient Light 
  vec3 ambient = baseColor * uAmbientStrength;

  // Directional light
    vec3 directional = calculateLight(
        normal,
        normalize(-uDirectionalDirection),
        viewDirection,
        uDirectionalColor,
        baseColor,
        uDirectionalIntensity
    );

    // Point light
    vec3 pointOffset = uPointPosition - vWorldPosition;
    float distanceToLight = length(pointOffset);
    vec3 pointDirection = normalize(pointOffset);

    // Reduce point light intensity over distance
    float attenuation = 1.0 / (
        1.0 + 0.2 * distanceToLight
        + 0.1 * distanceToLight * distanceToLight
    );

    vec3 point = calculateLight(
        normal,
        pointDirection,
        viewDirection,
        uPointColor,
        baseColor,
        uPointIntensity
    ) * attenuation;

    // Combine the lighting components
    vec3 finalColor = ambient + directional + point;

    // Create animated waves across the model
    float wave = vWorldPosition.y * 10.0
            - uTime * uAnimationSpeed;

    // Generate rainbow colors
    vec3 rainbow = 0.5 + 0.5 * cos(
        wave + vec3(0.0, 2.094, 4.188)
    );

    // Combine rainbow colors with existing lighting
    finalColor = mix(
        finalColor,
        rainbow * (0.3 + finalColor),
        clamp(uEffectStrength, 0.0, 1.0)
    );

    fragColor = vec4(finalColor, 1.0);
}
