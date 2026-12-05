package io.nicheblog.dreamdiary.feature.journal.entry.service;

import io.nicheblog.dreamdiary.feature.journal.entry.mapstruct.JournalEntryMapstruct;
import io.nicheblog.dreamdiary.feature.journal.entry.model.JournalEntryDto;
import io.nicheblog.dreamdiary.feature.journal.entry.repository.JournalEntryKeywordReadRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** ES 최신성 확인이 끝난 후보를 하나의 DB 읽기 snapshot에서 기존 DTO로 조립한다. */
@Service
@RequiredArgsConstructor
public class JournalEntryKeywordReadService {
    private final JournalEntryKeywordReadRepository repository;
    private final JournalEntryMapstruct mapstruct;

    /** ID 정렬·본문 조회·연관 필드의 DTO 매핑을 같은 트랜잭션에서 완료한다. */
    @Transactional(transactionManager="transactionManager",readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public List<JournalEntryDto> getListDto(final Map<String,Object> params) throws Exception {
        final List<JournalEntryDto> result=new ArrayList<>();
        for (var entity:repository.findOrdered(params)) {
            try {
                result.add(mapstruct.toDto(entity));
            } catch (final Exception error) {
                // 공통 목록의 listEntityToDto와 같은 예외 전파를 보존한다.
                throw new RuntimeException(error);
            }
        }
        return result;
    }
}
