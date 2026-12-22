package com.polymarket.search.controller;

import com.polymarket.search.model.SearchRequest;
import com.polymarket.search.model.SearchRequest.Sort;
import com.polymarket.search.service.SearchService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.io.IOException;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class SearchControllerTest {

    private final SearchService service = mock(SearchService.class);
    private final MockMvc http = MockMvcBuilders.standaloneSetup(new SearchController(service)).build();

    @ParameterizedTest
    @ValueSource(strings = {
            "page=0", "limit=0", "limit=101", "page=101&limit=100", "page=2147483647&limit=100",
            "min_price=-1", "min_price=5&max_price=1", "currency=BTC", "sort=drop",
            "lat=46", "lat=91&lng=0", "lat=46&lng=23&radius_km=0", "lat=NaN&lng=1",
    })
    void rejectsBadInput(String query) throws Exception {
        http.perform(get("/api/search?" + query)).andExpect(status().isBadRequest());
        verifyNoInteractions(service);
    }

    @Test
    void normalisesTheRequest() throws Exception {
        http.perform(get("/api/search").param("q", "  laptop ").param("category", "")
                .param("max_price", "100")).andExpect(status().isOk());

        var request = ArgumentCaptor.forClass(SearchRequest.class);
        verify(service).search(request.capture());
        assertEquals(new SearchRequest("laptop", null, null, null, "RON", null, 100L, null, null,
                null, null, null, Sort.RELEVANCE, 1, 24), request.getValue());
    }

    @Test
    void hidesTheCauseOfAnOutage() throws Exception {
        when(service.search(any())).thenThrow(new IOException("opensearch:9200 refused"));

        http.perform(get("/api/search"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.message").value("Search is temporarily unavailable"));
    }

    @Test
    void suggestsOnlyFromTwoCharacters() throws Exception {
        when(service.suggest("la")).thenReturn(List.of("Laptop"));

        http.perform(get("/api/search/suggest?q=l")).andExpect(content().json("{\"data\":[]}"));
        http.perform(get("/api/search/suggest?q=la")).andExpect(content().json("{\"data\":[\"Laptop\"]}"));
    }
}
