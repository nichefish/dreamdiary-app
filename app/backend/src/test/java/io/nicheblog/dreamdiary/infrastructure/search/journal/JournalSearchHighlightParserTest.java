package io.nicheblog.dreamdiary.infrastructure.search.journal;

import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchMatch.Segment;
import org.junit.jupiter.api.Test;
import java.io.IOException;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

/** 강조 태그와 문자 HTML·엔티티·리터럴 역슬래시를 구별하며 예상 밖 구조는 실패시킨다. */
class JournalSearchHighlightParserTest {
    private static final String FIXTURE_TEXT="&lt;mark&gt;&amp; &#x1f9ed; \\n ";
    private static final String FIXTURE_DECODED="<mark>& 🧭 \\n ", FIXTURE_TOKEN="도서", FIXTURE_NEXT_TOKEN="관";
    private static final List<String> FIXTURE_INVALID=List.of("<img src=x>","<mark class=x>FIXTURE_BAD</mark>","<mark><b>FIXTURE_BAD</b></mark>","<!--FIXTURE_BAD-->");
    @Test void decodesLiteralTextOnceAndOnlyMarksTheFixedElement() throws Exception {
        assertEquals(List.of(new Segment(FIXTURE_DECODED,false),new Segment(FIXTURE_TOKEN,true),new Segment(FIXTURE_NEXT_TOKEN,true)),
                JournalSearchHighlightParser.parse(FIXTURE_TEXT+"<mark>"+FIXTURE_TOKEN+"</mark><mark>"+FIXTURE_NEXT_TOKEN+"</mark>"));
    }
    @Test void rejectsUnexpectedElementsAttributesAndCommentsWithoutEchoingContent() {
        for(String fragment:FIXTURE_INVALID) {
            var error=assertThrows(IOException.class,() -> JournalSearchHighlightParser.parse(fragment));
            assertFalse(error.getMessage().contains("FIXTURE_BAD"));
        }
    }
}
