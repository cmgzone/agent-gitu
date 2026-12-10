package dev.agentgitu.mobile.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.delay
import kotlin.random.Random

/**
 * Exact Compose port of the Web `<agent-avatar>` clay character
 * (`src/server/ui-assets/scripts/agent-avatar.js`): 6 silhouettes, 5 expressions,
 * accent color, clay sheen, blinking eyes and the speaking/thinking micro-animations.
 */

/** Exact `AGENT_AVATAR_SHAPES` silhouette paths from the Web component (240×240 viewBox). */
val CLAY_AVATAR_SHAPE_PATHS: Map<String, String> = mapOf(
    "squircle" to "M 120 42 C 174 42 198 66 198 120 C 198 174 174 198 120 198 C 66 198 42 174 42 120 C 42 66 66 42 120 42 Z",
    "blob" to "M 124 42 C 166 40 194 68 197 108 C 200 152 174 194 126 197 C 76 200 43 168 42 122 C 41 74 78 44 124 42 Z",
    "cloud" to "M 94 52 C 110 38 134 38 150 52 C 174 48 196 68 194 94 C 208 112 204 144 182 158 C 180 184 156 198 132 192 C 116 204 92 200 80 184 C 54 186 38 164 46 140 C 32 120 38 90 60 80 C 60 58 78 48 94 52 Z",
    "pill" to "M 86 58 L 154 58 C 186 58 206 84 206 120 C 206 156 186 182 154 182 L 86 182 C 54 182 34 156 34 120 C 34 84 54 58 86 58 Z",
    "drop" to "M 120 38 C 148 68 194 106 194 142 C 194 178 162 198 120 198 C 78 198 46 178 46 142 C 46 106 92 68 120 38 Z",
    "triangle" to "M 120 44 C 138 44 196 144 196 168 C 196 190 174 196 120 196 C 66 196 44 190 44 168 C 44 144 102 44 120 44 Z",
)

/**
 * Saved character shape (`dot-*`) or legacy name → clay silhouette, matching Web
 * `SHAPE_SILHOUETTES` in `PlushPortrait.tsx` and `characterHtml()` in `ui-characters.ts`.
 */
val CLAY_SILHOUETTE_BY_CHARACTER: Map<String, String> = mapOf(
    "blob" to "blob",
    "orb" to "blob",
    "home-blob" to "blob",
    "dot-orb" to "blob",
    "dot-penta" to "blob",
    "penta" to "blob",
    "dot-orange" to "blob",
    "squircle" to "squircle",
    "block" to "squircle",
    "cube" to "squircle",
    "dot-block" to "squircle",
    "dot-blue" to "squircle",
    "dot-plus" to "squircle",
    "plus" to "squircle",
    "drop" to "drop",
    "tip" to "drop",
    "dot-tip" to "drop",
    "cloud" to "cloud",
    "hexa" to "cloud",
    "dot-hexa" to "cloud",
    "dot-mint" to "cloud",
    "luna" to "cloud",
    "dot-luna" to "cloud",
    "triangle" to "triangle",
    "nova" to "triangle",
    "dot-nova" to "triangle",
    "dot-purple" to "triangle",
    "pill" to "pill",
    "dia" to "pill",
    "dot-dia" to "pill",
    "dot-pill" to "pill",
)

/** Resolve a saved shape to one of the 6 clay silhouettes (unknown names fall back to blob). */
fun claySilhouetteFor(shapeName: String?): String =
    CLAY_SILHOUETTE_BY_CHARACTER[shapeName?.trim()?.lowercase()] ?: "blob"

/** Expression states supported by the Web `<agent-avatar>` component. */
enum class ClayAvatarExpression(val webName: String) {
    IDLE("idle"),
    HAPPY("happy"),
    SPEAKING("speaking"),
    THINKING("thinking"),
    SURPRISED("surprised");

    companion object {
        fun fromWebName(name: String?): ClayAvatarExpression =
            entries.firstOrNull { it.webName.equals(name?.trim(), ignoreCase = true) } ?: IDLE
    }
}

private data class ClayEyeSpec(
    val leftX: Float = 89f,
    val leftY: Float = 95f,
    val leftW: Float = 20f,
    val leftH: Float = 44f,
    val leftRx: Float = 10f,
    val rightX: Float = 131f,
    val rightY: Float = 95f,
    val rightW: Float = 20f,
    val rightH: Float = 44f,
    val rightRx: Float = 10f,
)

private fun eyeSpecFor(expression: ClayAvatarExpression): ClayEyeSpec = when (expression) {
    ClayAvatarExpression.SURPRISED -> ClayEyeSpec(
        leftX = 86f, leftY = 89f, leftW = 24f, leftH = 52f, leftRx = 12f,
        rightX = 130f, rightY = 89f, rightW = 24f, rightH = 52f, rightRx = 12f,
    )
    ClayAvatarExpression.THINKING -> ClayEyeSpec(
        leftX = 90f, leftY = 98f, leftW = 19f, leftH = 36f, leftRx = 9.5f,
        rightX = 132f, rightY = 94f, rightW = 19f, rightH = 40f, rightRx = 9.5f,
    )
    else -> ClayEyeSpec()
}

@Composable
fun ClayAgentAvatar(
    modifier: Modifier = Modifier,
    shape: String? = null,
    accent: Color = Color(0xFF9C6DF2),
    expression: ClayAvatarExpression = ClayAvatarExpression.IDLE,
    contentDescription: String? = null,
) {
    val silhouette = remember(shape) { claySilhouetteFor(shape) }
    val bodyPath = remember(silhouette) {
        PathParser().parsePathString(CLAY_AVATAR_SHAPE_PATHS.getValue(silhouette)).toPath()
    }

    // Natural blinking, like the Web component: 2.5–5s apart, skipped for happy/surprised.
    var blinking by remember { mutableStateOf(false) }
    LaunchedEffect(expression) {
        blinking = false
        val random = Random(expression.ordinal * 7919 + 17)
        while (true) {
            delay(2500L + random.nextLong(2500L))
            if (expression != ClayAvatarExpression.HAPPY && expression != ClayAvatarExpression.SURPRISED) {
                blinking = true
                delay(120)
                blinking = false
            }
        }
    }

    // speakPulse: eyes squash to 68% every 360ms while speaking.
    val speakScale by if (expression == ClayAvatarExpression.SPEAKING) {
        rememberInfiniteTransition(label = "claySpeak").animateFloat(
            initialValue = 1f,
            targetValue = 0.68f,
            animationSpec = infiniteRepeatable(tween(180, easing = LinearEasing), RepeatMode.Reverse),
            label = "claySpeakScale",
        )
    } else {
        remember { mutableFloatStateOf(1f) }
    }

    // thinkPulse: staggered 1.3s cycle for the three thought dots.
    val thinkPhase by if (expression == ClayAvatarExpression.THINKING) {
        rememberInfiniteTransition(label = "clayThink").animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(tween(1300, easing = LinearEasing)),
            label = "clayThinkPhase",
        )
    } else {
        remember { mutableFloatStateOf(0f) }
    }

    val semanticsModifier = if (contentDescription.isNullOrBlank()) {
        Modifier
    } else {
        Modifier.semantics { this.contentDescription = contentDescription }
    }

    Canvas(modifier = modifier.then(semanticsModifier)) {
        val unit = size.minDimension / 240f
        if (unit <= 0f) return@Canvas
        val originX = (size.width - 240f * unit) / 2f
        val originY = (size.height - 240f * unit) / 2f
        translate(originX, originY) {
            scale(unit, unit, pivot = Offset.Zero) {
                drawClayCharacter(
                    bodyPath = bodyPath,
                    accent = accent,
                    expression = expression,
                    blinking = blinking,
                    speakScale = speakScale,
                    thinkPhase = thinkPhase,
                )
            }
        }
    }
}

private fun DrawScope.drawClayCharacter(
    bodyPath: Path,
    accent: Color,
    expression: ClayAvatarExpression,
    blinking: Boolean,
    speakScale: Float,
    thinkPhase: Float,
) {
    // Ground shadow ellipse (cx 120, cy 212, rx 52, ry 9).
    drawOval(
        color = Color.Black.copy(alpha = 0.35f),
        topLeft = Offset(120f - 52f, 212f - 9f),
        size = Size(104f, 18f),
    )

    // Clay body + radial sheen (white highlight at 34%/28%, darkened rim).
    drawPath(bodyPath, color = accent)
    drawPath(
        path = bodyPath,
        brush = Brush.radialGradient(
            0f to Color.White.copy(alpha = 0.24f),
            0.65f to Color.White.copy(alpha = 0.02f),
            1f to Color.Black.copy(alpha = 0.18f),
            center = Offset(81.6f, 67.2f),
            radius = 163.2f,
        ),
    )

    // Eyes; thinking glances up-right, matching the Web avatar with cursor tracking off.
    val eyeDx = if (expression == ClayAvatarExpression.THINKING) 6.3f else 0f
    val eyeDy = if (expression == ClayAvatarExpression.THINKING) -4f else 0f
    translate(eyeDx, eyeDy) {
        if (expression == ClayAvatarExpression.HAPPY) {
            drawHappyEyes()
        } else {
            drawRoundEyes(
                spec = eyeSpecFor(expression),
                blinking = blinking,
                speakScale = if (expression == ClayAvatarExpression.SPEAKING) speakScale else 1f,
            )
        }
    }

    if (expression == ClayAvatarExpression.THINKING) {
        drawThinkingBubble(thinkPhase)
    }
    if (expression == ClayAvatarExpression.SURPRISED) {
        drawSurprisedAccent()
    }
}

private fun DrawScope.drawRoundEyes(spec: ClayEyeSpec, blinking: Boolean, speakScale: Float) {
    fun eye(color: Color, x: Float, y: Float, w: Float, h: Float, rx: Float) {
        drawRoundRect(
            color = color,
            topLeft = Offset(x, y),
            size = Size(w, h),
            cornerRadius = CornerRadius(rx, rx),
        )
    }
    if (blinking) {
        // Web blink only changes y/height; x, width and rx stay from the expression.
        eye(Color.White, spec.leftX, 114f, spec.leftW, 6f, spec.leftRx)
        eye(Color.White, spec.rightX, 114f, spec.rightW, 6f, spec.rightRx)
        return
    }
    val leftH = spec.leftH * speakScale
    val rightH = spec.rightH * speakScale
    // speakPulse scales around the eye centre at y = 117.
    val leftY = if (speakScale == 1f) spec.leftY else 117f - leftH / 2f
    val rightY = if (speakScale == 1f) spec.rightY else 117f - rightH / 2f
    eye(Color.White, spec.leftX, leftY, spec.leftW, leftH, spec.leftRx)
    eye(Color.White, spec.rightX, rightY, spec.rightW, rightH, spec.rightRx)
}

private fun DrawScope.drawHappyEyes() {
    val left = Path().apply {
        moveTo(85f, 119f)
        quadraticTo(99f, 101f, 113f, 119f)
    }
    val right = Path().apply {
        moveTo(127f, 119f)
        quadraticTo(141f, 101f, 155f, 119f)
    }
    val stroke = Stroke(width = 11f, cap = StrokeCap.Round)
    drawPath(left, color = Color.White, style = stroke)
    drawPath(right, color = Color.White, style = stroke)
}

private fun DrawScope.drawThinkingBubble(phase: Float) {
    val topLeft = Offset(156f, 40f)
    val bubbleSize = Size(54f, 28f)
    val radius = CornerRadius(14f, 14f)
    drawRoundRect(color = Color(0xFF18181B), topLeft = topLeft, size = bubbleSize, cornerRadius = radius)
    drawRoundRect(
        color = Color(0xFF3F3F46),
        topLeft = topLeft,
        size = bubbleSize,
        cornerRadius = radius,
        style = Stroke(width = 2f),
    )
    val dotXs = floatArrayOf(171f, 183f, 195f)
    dotXs.forEachIndexed { index, cx ->
        // Staggered like the Web delays 0s / 0.2s / 0.4s on a 1.3s loop.
        val t = ((phase - index * 0.2f / 1.3f) % 1f + 1f) % 1f
        val (alpha, dotScale) = thinkDotStyle(t)
        drawCircle(
            color = Color.White.copy(alpha = alpha),
            radius = 3.5f * dotScale,
            center = Offset(cx, 54f),
        )
    }
}

/** 0%/80%/100% → opacity .25 scale .8; 40% → opacity 1 scale 1.15. */
private fun thinkDotStyle(t: Float): Pair<Float, Float> {
    fun lerp(a: Float, b: Float, u: Float) = a + (b - a) * u
    return when {
        t <= 0.4f -> {
            val u = t / 0.4f
            lerp(0.25f, 1f, u) to lerp(0.8f, 1.15f, u)
        }
        t <= 0.8f -> {
            val u = (t - 0.4f) / 0.4f
            lerp(1f, 0.25f, u) to lerp(1.15f, 0.8f, u)
        }
        else -> 0.25f to 0.8f
    }
}

private fun DrawScope.drawSurprisedAccent() {
    val mark = Path().apply {
        moveTo(186f, 44f)
        lineTo(189f, 60f)
        moveTo(186f, 68f)
        lineTo(186f, 71f)
    }
    drawPath(mark, color = Color(0xFFFBBF24), style = Stroke(width = 5.5f, cap = StrokeCap.Round))
}
