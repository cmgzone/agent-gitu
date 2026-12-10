package dev.agentgitu.mobile

import dev.agentgitu.mobile.ui.components.ClayAvatarExpression
import dev.agentgitu.mobile.ui.components.claySilhouetteFor
import org.junit.Assert.assertEquals
import org.junit.Test

class ClayAvatarTest {

    @Test
    fun silhouetteMapping_matchesWebPlushPortrait() {
        assertEquals("blob", claySilhouetteFor("dot-orb"))
        assertEquals("blob", claySilhouetteFor("dot-penta"))
        assertEquals("squircle", claySilhouetteFor("dot-block"))
        assertEquals("squircle", claySilhouetteFor("dot-plus"))
        assertEquals("drop", claySilhouetteFor("dot-tip"))
        assertEquals("cloud", claySilhouetteFor("dot-hexa"))
        assertEquals("cloud", claySilhouetteFor("dot-luna"))
        assertEquals("triangle", claySilhouetteFor("dot-nova"))
        assertEquals("pill", claySilhouetteFor("dot-dia"))
        assertEquals("pill", claySilhouetteFor("dot-pill"))
        // Legacy aliases from CW_LEGACY_SHAPE_MAP / old character names.
        assertEquals("squircle", claySilhouetteFor("dot-blue"))
        assertEquals("triangle", claySilhouetteFor("dot-purple"))
        assertEquals("cloud", claySilhouetteFor("dot-mint"))
        // Unknown or missing shapes fall back to the blob, like the Web component.
        assertEquals("blob", claySilhouetteFor("unknown-shape"))
        assertEquals("blob", claySilhouetteFor(null))
    }

    @Test
    fun expressionParsing_matchesWebNames() {
        assertEquals(ClayAvatarExpression.THINKING, ClayAvatarExpression.fromWebName("thinking"))
        assertEquals(ClayAvatarExpression.SPEAKING, ClayAvatarExpression.fromWebName(" Speaking "))
        assertEquals(ClayAvatarExpression.SURPRISED, ClayAvatarExpression.fromWebName("surprised"))
        assertEquals(ClayAvatarExpression.HAPPY, ClayAvatarExpression.fromWebName("happy"))
        assertEquals(ClayAvatarExpression.IDLE, ClayAvatarExpression.fromWebName("idle"))
        assertEquals(ClayAvatarExpression.IDLE, ClayAvatarExpression.fromWebName(null))
    }
}
