package io.nicheblog.dreamdiary.infrastructure.search.journal;

import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchMatch.Segment;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/** HTML-encode된 ES 구절에서 고정 mark만 해석하고 원래 문자를 텍스트로 보존한다. */
final class JournalSearchHighlightParser {
    private JournalSearchHighlightParser() { }

    /** 문자로 쓴 HTML은 TextNode로 남는다. 예상 밖 요소·속성은 구절 본문을 로그에 남기지 않고 실패한다. */
    static List<Segment> parse(String encoded) throws IOException {
        var segments = new ArrayList<Segment>();
        for (Node node : Jsoup.parseBodyFragment(encoded).body().childNodes()) {
            if (node instanceof TextNode text) append(segments,text,false);
            else if (node instanceof Element element && "mark".equals(element.normalName()) && element.attributes().isEmpty()) {
                for (Node child : element.childNodes()) {
                    if (!(child instanceof TextNode text)) throw invalid();
                    append(segments,text,true);
                }
            } else throw invalid();
        }
        return List.copyOf(segments);
    }
    private static void append(List<Segment> segments, TextNode text, boolean matched) {
        if (!text.getWholeText().isEmpty()) segments.add(new Segment(text.getWholeText(),matched));
    }
    private static IOException invalid() { return new IOException("Journal search highlight structure invalid"); }
}
